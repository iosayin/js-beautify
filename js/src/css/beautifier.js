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

var Options = require('./options').Options;
var Output = require('../core/output').Output;
var Tokenizer = require('./tokenizer').Tokenizer;
var TOKEN = require('./tokenizer').TOKEN;

var lineBreak = /\r\n|[\r\n]/;
var allLineBreaks = /\r\n|[\r\n]/g;

function Beautifier(source_text, options) {
  this._source_text = source_text || '';
  // Allow the setting of language/file-type specific options
  // with inheritance of overall settings
  this._options = new Options(options);
  this._output = null;
  this._tokens = null;

  // https://developer.mozilla.org/en-US/docs/Web/CSS/At-rule
  this.NESTED_AT_RULE = {
    "page": true,
    "font-face": true,
    "keyframes": true,
    // also in CONDITIONAL_GROUP_RULE below
    "media": true,
    "supports": true,
    "document": true
  };
  this.CONDITIONAL_GROUP_RULE = {
    "media": true,
    "supports": true,
    "document": true
  };
  this.NON_SEMICOLON_NEWLINE_PROPERTY = [
    "grid-template-areas",
    "grid-template"
  ];

}

// Marks the whitespace before the next token as handled, so that it isn't
// preserved as a space.
// When preserve_newlines is true, outputs new lines for the newlines in it; if
// the user has preserve_newlines off, only the first one will be output.
Beautifier.prototype.skip_whitespace = function(preserve_newlines) {
  this._whitespace_handled = true;
  if (preserve_newlines) {
    var newlines = this._tokens.peek().newlines;
    for (var i = 0; i < newlines && (i === 0 || i < this._options.max_preserve_newlines); i++) {
      this._output.add_new_line(true);
    }
  }
};

Beautifier.prototype.print_string = function(output_string) {
  this._output.set_indent(this._indentLevel);
  this._output.non_breaking_space = true;
  this._output.add_token(output_string);
};

Beautifier.prototype.print_token = function(token) {
  // QUIRK: if the input ends with a backslash inside a string, url, interpolation, or
  // delimited name, "null" is added
  this.print_string(token.incomplete_escape ? token.text + 'null' : token.text);
};

Beautifier.prototype.preserve_single_space = function() {
  if (this._is_after_space) {
    this._output.space_before_token = true;
  }
};

// Whether the text comes directly before the token, without whitespace between them.
// QUIRK: it can also be the end of a longer or escaped text, so "with" matches
// "bandwith", "grid-template" matches "my-grid-template", and "&" matches "\&".
Beautifier.prototype.is_directly_after = function(token, text) {
  return !token.full_whitespace_before && token.previous.text.slice(-text.length).toLowerCase() === text;
};

Beautifier.prototype.indent = function() {
  this._indentLevel++;
};

Beautifier.prototype.outdent = function() {
  if (this._indentLevel > 0) {
    this._indentLevel--;
  }
};

/*_____________________--------------------_____________________*/

Beautifier.prototype.beautify = function() {
  if (this._options.disabled) {
    return this._source_text;
  }

  var source_text = this._source_text;
  var eol = this._options.eol;
  if (eol === 'auto') {
    eol = '\n';
    if (source_text && lineBreak.test(source_text || '')) {
      eol = source_text.match(lineBreak)[0];
    }
  }


  // HACK: newline parsing inconsistent. This brute force normalizes the this._input.
  source_text = source_text.replace(allLineBreaks, '\n');

  // reset
  var baseIndentString = source_text.match(/^[\t ]*/)[0];

  this._output = new Output(this._options, baseIndentString);
  this._tokens = new Tokenizer(source_text, this._options).tokenize();
  this._indentLevel = 0;
  this._nestedLevel = 0;
  this._parenLevel = 0;
  this._bracketLevel = 0; // Tracks nested square brackets; reset at '{', '}' and ';'

  this._insideRule = false;
  // This is the value side of a property value pair (blue in the following ex)
  // label { content: blue }
  this._insidePropertyValue = false;
  this._enteringConditionalGroup = false;
  this._insideNonNestedAtRule = false;
  this._insideScssMap = false;
  this._insideNonSemiColonValues = false;

  this._whitespace_handled = false;
  this._is_after_space = false;

  var token = this._tokens.next();
  while (token) {
    this._is_after_space = !this._whitespace_handled && token.full_whitespace_before !== '';
    this._whitespace_handled = false;
    this.handle_token(token);
    token = this._tokens.next();
  }

  return this._output.get_code(eol);
};

Beautifier.prototype.handle_token = function(token) {
  switch (token.type) {
    case TOKEN.BLOCK_COMMENT:
      this.handle_block_comment(token);
      break;
    case TOKEN.COMMENT:
      this.handle_comment(token);
      break;
    case TOKEN.VARIABLE:
      this.handle_variable(token);
      break;
    case TOKEN.AT_KEYWORD:
      this.handle_at_keyword(token);
      break;
    case TOKEN.INTERPOLATION:
      this.preserve_single_space();
      this.print_token(token);
      break;
    case TOKEN.BLOCK_OPEN:
      this.handle_block_open(token);
      break;
    case TOKEN.BLOCK_CLOSE:
      this.handle_block_close(token);
      break;
    case TOKEN.COLON:
      this.handle_colon(token);
      break;
    case TOKEN.STRING:
      this.handle_string(token);
      break;
    case TOKEN.SEMICOLON:
      this.handle_semicolon(token);
      break;
    case TOKEN.URL_OPEN:
      this.handle_url_open(token);
      break;
    case TOKEN.URL:
      this.handle_url(token);
      break;
    case TOKEN.PAREN_OPEN:
      this.handle_paren_open(token);
      break;
    case TOKEN.PAREN_CLOSE:
      this.handle_paren_close(token);
      break;
    case TOKEN.BRACKET_OPEN:
      // QUIRK: a newline after "[" becomes a space, and one before "]" is removed
      this.preserve_single_space();
      this.print_token(token);
      this._bracketLevel++;
      break;
    case TOKEN.BRACKET_CLOSE:
      this._bracketLevel = Math.max(0, this._bracketLevel - 1);
      this.print_token(token);
      break;
    case TOKEN.COMMA:
      this.handle_comma(token);
      break;
    case TOKEN.OPERATOR:
      this.handle_operator(token);
      break;
    case TOKEN.EQUALS:
      this.handle_equals(token);
      break;
    case TOKEN.EXCLAMATION:
      this.handle_exclamation(token);
      break;
    case TOKEN.WORD:
      this.handle_word(token);
      break;
  }
};

Beautifier.prototype.handle_block_comment = function(token) {
  // Always start block comments on a new line.
  // This handles scenarios where a block comment immediately
  // follows a property definition on the same line or where
  // minified code is being beautified.
  this._output.add_new_line();
  this.print_token(token);

  // Ensures any new lines following the comment are preserved
  this.skip_whitespace(true);

  // Block comments are followed by a new line so they don't
  // share a line with other properties
  this._output.add_new_line();
};

Beautifier.prototype.handle_comment = function(token) {
  // Preserves the space before a comment
  // on the same line as a rule
  this._output.space_before_token = true;
  this.print_token(token);

  // Ensures any new lines following the comment are preserved
  this.skip_whitespace(true);
};

Beautifier.prototype.handle_variable = function(token) {
  this.preserve_single_space();
  this.print_token(token);
  if (token.delimited) {
    this._output.space_before_token = true;
  } else {
    this.preserve_grid_row(token);
  }

  // might be sass variable
  if (!this._insideScssMap && this._parenLevel === 0 && token.delimited && token.text.indexOf(':') !== -1) {
    this._insidePropertyValue = true;
    this.indent();
  }
};

Beautifier.prototype.handle_at_keyword = function(token) {
  this.preserve_single_space();
  this.print_token(token);
  if (token.delimited) {
    this._output.space_before_token = true;
  } else {
    this.preserve_grid_row(token);
  }

  // QUIRK: the name is ignored if anything other than a space or colon follows it, so
  // "@media(" and "@font-face{" are treated as non-nested at-rules
  var name = token.delimited ? token.text.substring(1) : '';

  if (this._parenLevel === 0 && name.indexOf(':') !== -1) {
    // might be less variable
    this._insidePropertyValue = true;
    this.indent();
  } else if (name in this.NESTED_AT_RULE) {
    // might be a nesting at-rule
    // QUIRK: "in" also finds properties that every object has, such as "toString"
    this._nestedLevel += 1;
    if (name in this.CONDITIONAL_GROUP_RULE) {
      this._enteringConditionalGroup = true;
    }
  } else if (this._parenLevel === 0 && !this._insidePropertyValue) {
    // might be a non-nested at-rule
    this._insideNonNestedAtRule = true;
  }
};

Beautifier.prototype.handle_block_open = function(token) {
  this._bracketLevel = 0;
  if (this._insidePropertyValue) {
    this._insidePropertyValue = false;
    this.outdent();
  }

  // non nested at rule becomes nested
  this._insideNonNestedAtRule = false;

  // when entering conditional groups, only rulesets are allowed
  if (this._enteringConditionalGroup) {
    this._enteringConditionalGroup = false;
    this._insideRule = (this._indentLevel >= this._nestedLevel);
  } else {
    // otherwise, declarations are also allowed
    this._insideRule = (this._indentLevel >= this._nestedLevel - 1);
  }
  if (this._options.newline_between_rules && this._insideRule) {
    // QUIRK: this looks at lines of output, so it also adds an empty line before the first
    // nested rule if that rule starts on an earlier line, as with "a,\nb {" (#1489)
    if (this._output.previous_line && this._output.previous_line.item(-1) !== '{') {
      this._output.ensure_empty_line_above('/', ',');
    }
  }

  this._output.space_before_token = true;

  // The difference in print_token and indent order is necessary to indent the '{' correctly
  if (this._options.brace_style === 'expand') {
    this._output.add_new_line();
    this.print_token(token);
    this.indent();
    this._output.set_indent(this._indentLevel);
  } else {
    // inside mixin and first param is object
    // QUIRK: the matching "}" still outdents, so what follows has one level less (#2380)
    // QUIRK: this also happens after an unquoted url, as in "@document url(foo) {"
    if (token.previous.type === TOKEN.PAREN_OPEN || token.previous.type === TOKEN.URL) {
      this._output.space_before_token = false;
    } else if (token.previous.type !== TOKEN.COMMA) {
      this.indent();
    }
    this.print_token(token);
  }

  this.skip_whitespace(true);
  this._output.add_new_line();
};

Beautifier.prototype.handle_block_close = function(token) {
  this._bracketLevel = 0;
  this.outdent();
  this._output.add_new_line();
  if (token.previous.type === TOKEN.BLOCK_OPEN) {
    this._output.trim(true);
  }

  if (this._insidePropertyValue) {
    this.outdent();
    this._insidePropertyValue = false;
  }
  this.print_token(token);
  this._insideRule = false;
  if (this._nestedLevel) {
    this._nestedLevel--;
  }

  this.skip_whitespace(true);
  this._output.add_new_line();

  var next_type = this._tokens.peek().type;
  if (this._options.newline_between_rules && !this._output.just_added_blankline()) {
    if (next_type !== TOKEN.BLOCK_CLOSE) {
      this._output.add_new_line(true);
    }
  }
  if (next_type === TOKEN.PAREN_CLOSE) {
    this._output.trim(true);
    if (this._options.brace_style === "expand") {
      this._output.add_new_line(true);
    }
  }
};

Beautifier.prototype.handle_colon = function(token) {
  for (var i = 0; i < this.NON_SEMICOLON_NEWLINE_PROPERTY.length; i++) {
    if (this.is_directly_after(token, this.NON_SEMICOLON_NEWLINE_PROPERTY[i])) {
      this._insideNonSemiColonValues = true;
      break;
    }
  }

  if ((this._insideRule || this._enteringConditionalGroup) &&
    !this._insideNonNestedAtRule && this._parenLevel === 0 && !token.block_ahead &&
    !this.is_directly_after(token, '&') && !this.is_directly_after(token, '(')) {
    // 'property: value' delimiter
    // which could be in a conditional group query

    this.print_token(token);
    if (!this._insidePropertyValue) {
      this._insidePropertyValue = true;
      this._output.space_before_token = true;
      this.skip_whitespace(true);
      this.indent();
    }
  } else {
    // sass/less parent reference don't use a space
    // sass nested pseudo-class don't use a space

    // preserve space before pseudoclasses/pseudoelements, as it means "in any child"
    // QUIRK: a space counts here even if it was already skipped, or is escaped, and it is
    // also kept in media features such as "(max-width : 1px)" (#1737)
    var text_before = token.full_whitespace_before || token.previous.text;
    if (this._is_after_space || text_before.charAt(text_before.length - 1) === ' ') {
      this._output.space_before_token = true;
    }

    // pseudo-class, or pseudo-element if there is a second colon
    this.print_token(token);
    var next = this._tokens.peek();
    if (next.type === TOKEN.COLON && !next.full_whitespace_before) {
      this.print_token(this._tokens.next());
    }
  }
};

Beautifier.prototype.handle_string = function(token) {
  if (token.previous.type === TOKEN.STRING) {
    this._output.space_before_token = true;
  }
  this.preserve_single_space();
  this.print_token(token);
  this.skip_whitespace(true);
};

Beautifier.prototype.handle_semicolon = function(token) {
  this._bracketLevel = 0;
  this._insideNonSemiColonValues = false;
  if (this._parenLevel === 0) {
    if (this._insidePropertyValue) {
      this.outdent();
      this._insidePropertyValue = false;
    }
    this._insideNonNestedAtRule = false;
    this.print_token(token);
    this.skip_whitespace(true);

    // This maintains single line comments on the same
    // line. Block comments are also affected, but
    // a new line is always output before one inside
    // that section
    // QUIRK: this is meant for comments, but any text that starts with "/" counts
    if (this._tokens.peek().text.charAt(0) !== '/') {
      this._output.add_new_line();
    }
  } else {
    this.print_token(token);
    this.skip_whitespace(true);
    this._output.space_before_token = true;
  }
};

Beautifier.prototype.handle_url_open = function(token) {
  this.print_token(token);
  this.skip_whitespace(false);
  this._parenLevel++;
  this.indent();
};

Beautifier.prototype.handle_url = function(token) {
  // Includes the closing parenthesis
  this.print_token(token);
  this._parenLevel--;
  this.outdent();
};

Beautifier.prototype.handle_paren_open = function(token) {
  this.preserve_single_space();
  if (this.is_directly_after(token, 'with')) {
    this._output.space_before_token = true;
  }
  this.print_token(token);

  // handle scss/sass map
  if (!this._insideScssMap && this._insidePropertyValue && this._options.selector_separator_newline &&
    token.previous.type === TOKEN.VARIABLE && (token.previous.delimited || token.previous.text === '$')) {
    this._output.add_new_line();
    this._insideScssMap = true;
  } else {
    this.skip_whitespace(false);
    this._parenLevel++;
    this.indent();
  }
};

Beautifier.prototype.handle_paren_close = function(token) {
  if (this._parenLevel) {
    this._parenLevel--;
    this.outdent();
    this.print_token(token);
  } else if (this._insideScssMap) {
    this._insideScssMap = false;
    // Align ')' with the variable, then let the semicolon or brace end the declaration.
    this.outdent();
    this._output.add_new_line();
    this.print_token(token);
    this.indent();
  } else {
    this.print_token(token);
  }
};

Beautifier.prototype.handle_comma = function(token) {
  var next = this._tokens.peek();
  this.print_token(token);
  if (this._bracketLevel > 0 && !next.newlines) {
    // Inside [...] (Tailwind arbitrary values, SCSS lists) with no newline after
    // the comma: keep one space if the source had whitespace, otherwise none.
    this.skip_whitespace(false);
    if (next.full_whitespace_before) {
      this._output.space_before_token = true;
    }
  } else {
    this.skip_whitespace(true);
    if (this._options.selector_separator_newline && (!this._insidePropertyValue || this._insideScssMap) &&
      this._parenLevel === 0 && !this._insideNonNestedAtRule) {
      this._output.add_new_line();
    } else {
      this._output.space_before_token = true;
    }
  }
};

Beautifier.prototype.handle_operator = function(token) {
  var next = this._tokens.peek();
  if (this._parenLevel > 0 && (token.text === '>' || token.text === '<') &&
    next.type === TOKEN.EQUALS && !next.full_whitespace_before) {
    // Media query range operator: >= or <=
    // Ensure a single space before and after the operator
    this._output.space_before_token = true;
    this.print_token(token);
    this.print_token(this._tokens.next());
    this.skip_whitespace(false);
    this._output.space_before_token = true;
  } else if (token.text !== '<' && !this._insidePropertyValue && this._parenLevel === 0) {
    // handle combinator spacing
    // QUIRK: this isn't always a combinator. It splits "[a~=b]" (#2052) and ">=" with
    // space_around_combinator, and removes the space before ">=" without it.
    if (this._options.space_around_combinator) {
      this._output.space_before_token = true;
      this.print_token(token);
      this._output.space_before_token = true;
    } else {
      this.print_token(token);
      // squash extra whitespace
      this.skip_whitespace(false);
    }
  } else {
    this.handle_word(token);
  }
};

Beautifier.prototype.handle_equals = function(token) {
  // no whitespace before or after
  this.print_token(token);

  // scss comparison operators (==, !=, <=, >=) keep the space after them
  var previous = token.previous;
  if (previous.type !== TOKEN.EQUALS && previous.type !== TOKEN.EXCLAMATION &&
    previous.text !== '<' && previous.text !== '>') {
    this.skip_whitespace(false);
  }
};

Beautifier.prototype.handle_exclamation = function(token) {
  if (this.is_directly_after(token, '\\')) {
    // QUIRK: only an escaped backslash gets here, "\!" is part of a word
    this.handle_word(token);
  } else { // !important
    // QUIRK: a space after it is kept, as in "! important"
    this._output.space_before_token = true;
    this.print_token(token);
  }
};

Beautifier.prototype.handle_word = function(token) {
  // QUIRK: this adds a space even if there was none, so '"a"+b' becomes '"a" +b'
  if (token.previous.type === TOKEN.STRING) {
    this._output.space_before_token = true;
  }
  this.preserve_single_space();
  this.print_token(token);
  this.preserve_grid_row(token);
};

// Grid templates have one row on each line
Beautifier.prototype.preserve_grid_row = function(token) {
  if (this._insideNonSemiColonValues && token.text !== '$' && token.text !== '@' &&
    this._tokens.peek().full_whitespace_before.charAt(0) === '\n') {
    this._output.add_new_line();
  }
};

module.exports.Beautifier = Beautifier;
