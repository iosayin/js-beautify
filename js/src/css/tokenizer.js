/*jshint node:true */
/*

  The MIT License (MIT)

  Copyright (c) 2007-2018 Einar Lielmanis, Liam Newman, and contributors.

  Permission is hereby granted, free of charge, to any person
  obtaining a copy of this software and associated documentation files
  (the "Software"), to deal in the Software without restriction,
  including without limitation the rights to use, copy, modify, merge,
  publish, distribute, sublicense, and/or sell copies of the Software,
  and to permit persons to whom the Software is furnished to do so,
  subject to the following conditions:

  The above copyright notice and this permission notice shall be
  included in all copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
  EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
  MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
  NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
  BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
  ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
*/

'use strict';

var BaseTokenizer = require('../core/tokenizer').Tokenizer;
var BASETOKEN = require('../core/tokenizer').TOKEN;
var Directives = require('../core/directives').Directives;
var Pattern = require('../core/pattern').Pattern;

var TOKEN = {
  BLOCK_OPEN: 'TK_BLOCK_OPEN', // {
  BLOCK_CLOSE: 'TK_BLOCK_CLOSE', // }
  PAREN_OPEN: 'TK_PAREN_OPEN', // (
  PAREN_CLOSE: 'TK_PAREN_CLOSE', // )
  BRACKET_OPEN: 'TK_BRACKET_OPEN', // [
  BRACKET_CLOSE: 'TK_BRACKET_CLOSE', // ]
  URL_OPEN: 'TK_URL_OPEN', // the parenthesis in "url("
  URL: 'TK_URL', // unquoted url, including the closing parenthesis
  COLON: 'TK_COLON',
  SEMICOLON: 'TK_SEMICOLON',
  COMMA: 'TK_COMMA',
  EQUALS: 'TK_EQUALS',
  EXCLAMATION: 'TK_EXCLAMATION',
  OPERATOR: 'TK_OPERATOR', // > < + ~
  STRING: 'TK_STRING',
  VARIABLE: 'TK_VARIABLE', // $name, see _read_name()
  AT_KEYWORD: 'TK_AT_KEYWORD', // @name, see _read_name()
  INTERPOLATION: 'TK_INTERPOLATION', // #{...} @{...}
  BLOCK_COMMENT: 'TK_BLOCK_COMMENT',
  COMMENT: 'TK_COMMENT',
  WORD: 'TK_WORD', // any other run of characters
  START: BASETOKEN.START,
  RAW: BASETOKEN.RAW,
  EOF: BASETOKEN.EOF
};

var directives_core = new Directives(/\/\*/, /\*\//);

var punctuation = {
  '{': TOKEN.BLOCK_OPEN,
  '}': TOKEN.BLOCK_CLOSE,
  '(': TOKEN.PAREN_OPEN,
  ')': TOKEN.PAREN_CLOSE,
  '[': TOKEN.BRACKET_OPEN,
  ']': TOKEN.BRACKET_CLOSE,
  ':': TOKEN.COLON,
  ';': TOKEN.SEMICOLON,
  ',': TOKEN.COMMA,
  '=': TOKEN.EQUALS,
  '!': TOKEN.EXCLAMATION,
  '>': TOKEN.OPERATOR,
  '<': TOKEN.OPERATOR,
  '+': TOKEN.OPERATOR,
  '~': TOKEN.OPERATOR
};

// Everything matched by \s, except for the characters that the base pattern always includes
var whitespace_chars = /\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff/.source;
var whitespace_char = new RegExp('[\\t\\n\\r ' + whitespace_chars + ']');

// The other characters that end a word
var word_end_chars = '\\t\\n\\r {}()[\\]:;,=!><+~$@"\'#\\/\\\\';

// Splits css, scss and less source into tokens.
//
// Every character of the input is in exactly one token, as part of either its
// full_whitespace_before or its text. Comments are ordinary tokens in the stream.
// Line breaks in the input must already be normalized to "\n".
//
// How the input is split never depends on whether it is inside a selector, a
// value, or parentheses. Only the beautifier keeps track of that.
//
// Comments marked QUIRK, here and in the beautifier, point out behavior that looks
// like a bug. It is kept for now because changing it changes the output.
var Tokenizer = function(input_string, options) {
  BaseTokenizer.call(this, input_string, options);

  this._patterns.whitespace = this._patterns.whitespace.matching(whitespace_chars, '');

  var pattern_reader = new Pattern(this._input);

  this.__patterns = {
    comment: pattern_reader.starting_with(/\/\//).until(/[\n\r\u2028\u2029]/),
    block_comment: pattern_reader.starting_with(/\/\*/).until_after(/\*\//),
    // Must stop at the same whitespace as above, or whitespace could be read as an empty word
    word: pattern_reader.until('[' + whitespace_chars + word_end_chars + ']'),
    // These also stop at newlines, so a missing delimiter only affects one line.
    // QUIRK: the newline becomes part of the token, and an interpolation ends at the
    // first "}", even one inside a string.
    name: pattern_reader.until(/[: \n\\]/),
    single_quote: pattern_reader.until(/['\n\\]/),
    double_quote: pattern_reader.until(/["\n\\]/),
    interpolation: pattern_reader.until(/[}\n\\]/),
    url: pattern_reader.until(/[)\n\\]/)
  };
};
Tokenizer.prototype = new BaseTokenizer();

Tokenizer.prototype._is_opening = function(current_token) {
  return current_token.type === TOKEN.BLOCK_OPEN || current_token.type === TOKEN.PAREN_OPEN ||
    current_token.type === TOKEN.BRACKET_OPEN || current_token.type === TOKEN.URL_OPEN;
};

// Only the innermost open token can be closed. After an unclosed one, the tokens
// around it are never closed.
Tokenizer.prototype._is_closing = function(current_token, open_token) {
  switch (current_token.type) {
    case TOKEN.BLOCK_CLOSE:
      return open_token.type === TOKEN.BLOCK_OPEN;
    case TOKEN.BRACKET_CLOSE:
      return open_token.type === TOKEN.BRACKET_OPEN;
    case TOKEN.PAREN_CLOSE:
      return open_token.type === TOKEN.PAREN_OPEN || open_token.type === TOKEN.URL_OPEN;
    case TOKEN.URL:
      // Includes the closing parenthesis. If that is missing, the url still ends here.
      return open_token.type === TOKEN.URL_OPEN;
  }
  return false;
};

Tokenizer.prototype._reset = function() {
  this.__whitespace = '';
  this.__position = 0;
  this.__next_name_check = 0;
};

Tokenizer.prototype.tokenize = function() {
  var tokens = BaseTokenizer.prototype.tokenize.call(this);
  this._find_blocks_ahead(tokens);
  return tokens;
};

Tokenizer.prototype._readWhitespace = function() {
  this.__whitespace = BaseTokenizer.prototype._readWhitespace.call(this);
  this.__position += this.__whitespace.length;
  return this.__whitespace;
};

Tokenizer.prototype._create_token = function(type, text) {
  var token = BaseTokenizer.prototype._create_token.call(this, type, text);
  // All of the whitespace, while whitespace_before is only the part after the last newline
  token.full_whitespace_before = this.__whitespace;
  token.delimited = false; // VARIABLE, AT_KEYWORD: see _read_name()
  token.incomplete_escape = false; // the input ends with a backslash inside this token
  token.block_ahead = false; // COLON: see _find_blocks_ahead()
  this.__position += text.length;
  return token;
};

Tokenizer.prototype._get_next_token = function(previous_token, open_token) { // jshint unused:false
  var token = null;
  this._readWhitespace();
  var c = this._input.peek();

  if (c === null) {
    return this._create_token(TOKEN.EOF, '');
  }

  token = token || this._read_url(c, previous_token);
  token = token || this._read_punctuation(c, previous_token);
  token = token || this._read_string(c);
  token = token || this._read_comment(c);
  token = token || this._read_interpolation(c);
  token = token || this._read_name(c);
  token = token || this._read_word();

  return token;
};

Tokenizer.prototype._read_url = function(c, previous_token) {
  if (previous_token.type === TOKEN.URL_OPEN && c !== ')' && c !== '"' && c !== '\'') {
    // The first character is never special, not even a backslash
    return this._read_delimited(TOKEN.URL, this.__patterns.url);
  }
  return null;
};

Tokenizer.prototype._read_punctuation = function(c, previous_token) {
  var type = punctuation[c];
  if (!type) {
    return null;
  }

  // QUIRK: any name that ends in "url" counts, such as "curl("
  if (c === '(' && !this.__whitespace && previous_token.text.slice(-3).toLowerCase() === 'url') {
    type = TOKEN.URL_OPEN;
  }
  return this._create_token(type, this._input.next());
};

Tokenizer.prototype._read_string = function(c) {
  if (c === '"') {
    return this._read_delimited(TOKEN.STRING, this.__patterns.double_quote);
  } else if (c === '\'') {
    return this._read_delimited(TOKEN.STRING, this.__patterns.single_quote);
  }
  return null;
};

Tokenizer.prototype._read_comment = function(c) {
  var token = null;
  var next = c === '/' ? this._input.peek(1) : null;
  if (next === '*') {
    var comment = this.__patterns.block_comment.read();
    var directives = directives_core.get_directives(comment);
    if (directives && directives.ignore === 'start') {
      comment += directives_core.readIgnored(this._input);
    }
    token = this._create_token(TOKEN.BLOCK_COMMENT, comment);
    token.directives = directives;
  } else if (next === '/') {
    token = this._create_token(TOKEN.COMMENT, this.__patterns.comment.read());
  }
  return token;
};

Tokenizer.prototype._read_interpolation = function(c) {
  if ((c === '#' || c === '@') && this._input.peek(1) === '{') {
    return this._read_delimited(TOKEN.INTERPOLATION, this.__patterns.interpolation);
  }
  return null;
};

// Reads scss variables, less variables, and at-rules.
// If the first delimiter after the name is a space or a colon, the token is "delimited".
// It then includes the colon.
// QUIRK: a delimited name includes characters such as ">", so "$a>$b " is one token.
Tokenizer.prototype._read_name = function(c) {
  if (c !== '$' && c !== '@') {
    return null;
  }

  var type = c === '$' ? TOKEN.VARIABLE : TOKEN.AT_KEYWORD;
  if (this.__position >= this.__next_name_check) {
    var name = this._input.peekUntilAfter(/[: ,;{}()[\]\/='"]/g);
    var delimiter = name.charAt(name.length - 1);
    if (delimiter === ':' || delimiter === ' ') {
      var token = this._read_delimited(type, this.__patterns.name);
      token.delimited = true;
      return token;
    }
    // Any other name before this delimiter would find the same one, so don't search again
    this.__next_name_check = this.__position + name.length;
  }
  // There may be no name at all, as in "$(" or "@>"
  return this._create_token(type, this._input.next() + this._read_word_text());
};

Tokenizer.prototype._read_word = function() {
  return this._create_token(TOKEN.WORD, this._read_word_text());
};

Tokenizer.prototype._read_word_text = function() {
  var resulting_string = this.__patterns.word.read();
  var c = this._input.peek();

  while (c === '\\' || c === '#' || c === '/') {
    var next = this._input.peek(1);
    if ((c === '#' && next === '{') || (c === '/' && (next === '/' || next === '*'))) {
      break;
    }
    resulting_string += this._input.next();
    if (c === '\\' && next !== null) {
      resulting_string += this._input.next();
    }
    resulting_string += this.__patterns.word.read();
    c = this._input.peek();
  }

  return resulting_string;
};

// Reads one character, and then up to and including the first unescaped
// character that the pattern stops at.
Tokenizer.prototype._read_delimited = function(type, pattern) {
  var resulting_string = this._input.next() + pattern.read();
  var c = this._input.next();
  var incomplete_escape = false;

  while (c === '\\') {
    resulting_string += c;
    if (this._input.hasNext()) {
      resulting_string += this._input.next() + pattern.read();
    } else {
      incomplete_escape = true;
    }
    c = this._input.next();
  }
  resulting_string += c || '';

  if (type === TOKEN.VARIABLE || type === TOKEN.AT_KEYWORD) {
    // Leave whitespace after the name for the next token
    var end = resulting_string.length;
    while (whitespace_char.test(resulting_string.charAt(end - 1))) {
      this._input.back();
      end--;
    }
    resulting_string = resulting_string.substring(0, end);
  }

  var token = this._create_token(type, resulting_string);
  token.incomplete_escape = incomplete_escape;
  return token;
};

// For each colon, finds out whether a block opens before the current declaration,
// block, or parenthesis ends, which means the colon is part of a selector.
// This goes backwards so that it only has to look at each character once.
//
// QUIRK: characters inside strings and comments count, and the character directly
// after the colon does not.
Tokenizer.prototype._find_blocks_ahead = function(tokens) {
  var token = null;
  while (tokens.hasNext()) {
    token = tokens.next();
  }
  tokens.restart();

  var block_opens = false; // the next one of "{", "}" and ";" is "{"
  var unmatched_parens = 0; // number of ")" before it that have no "("
  var ahead = false; // the result for the start of the following token
  var ahead_after_first_char = false;

  while (token) {
    if (token.type === TOKEN.COLON) {
      token.block_ahead = token.next.full_whitespace_before ? ahead : ahead_after_first_char;
    }

    ahead_after_first_char = ahead;
    for (var i = token.text.length - 1; i >= 0; i--) {
      if (i === 0) {
        ahead_after_first_char = block_opens && unmatched_parens === 0;
      }
      var c = token.text.charAt(i);
      if (c === '{' || c === '}' || c === ';') {
        block_opens = c === '{';
        unmatched_parens = 0;
      } else if (c === ')') {
        unmatched_parens++;
      } else if (c === '(' && unmatched_parens > 0) {
        unmatched_parens--;
      }
    }
    ahead = block_opens && unmatched_parens === 0;
    token = token.previous;
  }
};

module.exports.Tokenizer = Tokenizer;
module.exports.TOKEN = TOKEN;
