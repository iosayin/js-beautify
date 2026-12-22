/*jshint mocha:true */
'use strict';

var assert = require('assert');
var Tokenizer = require('../../src/css/tokenizer').Tokenizer;
var TOKEN = require('../../src/css/tokenizer').TOKEN;

function tokenize(input) {
  var stream = new Tokenizer(input).tokenize();
  var tokens = [];
  while (stream.hasNext()) {
    tokens.push(stream.next());
  }
  return tokens;
}

// Lists the tokens as [type, text], without the last token, which must be EOF
function summarize(input) {
  var tokens = tokenize(input);
  assert.strictEqual(tokens.pop().type, TOKEN.EOF);
  return tokens.map(function(token) {
    return [token.type, token.text];
  });
}

function find(tokens, type) {
  return tokens.filter(function(token) {
    return token.type === type;
  });
}

describe('CSS Tokenizer', function() {
  describe('tokenize', function() {
    it('should return only EOF for empty input', function() {
      assert.deepStrictEqual(summarize(''), []);
    });

    it('should split a rule', function() {
      assert.deepStrictEqual(summarize('a > b, .c { color: #fff !important; }'), [
        [TOKEN.WORD, 'a'],
        [TOKEN.OPERATOR, '>'],
        [TOKEN.WORD, 'b'],
        [TOKEN.COMMA, ','],
        [TOKEN.WORD, '.c'],
        [TOKEN.BLOCK_OPEN, '{'],
        [TOKEN.WORD, 'color'],
        [TOKEN.COLON, ':'],
        [TOKEN.WORD, '#fff'],
        [TOKEN.EXCLAMATION, '!'],
        [TOKEN.WORD, 'important'],
        [TOKEN.SEMICOLON, ';'],
        [TOKEN.BLOCK_CLOSE, '}']
      ]);
    });

    it('should split an attribute selector', function() {
      assert.deepStrictEqual(summarize('[a*="b"]'), [
        [TOKEN.BRACKET_OPEN, '['],
        [TOKEN.WORD, 'a*'],
        [TOKEN.EQUALS, '='],
        [TOKEN.STRING, '"b"'],
        [TOKEN.BRACKET_CLOSE, ']']
      ]);
    });

    it('should reproduce the input exactly', function() {
      [
        ' \n\ta  \n\n  b\t\n',
        'a{b:c}/* d */// e\n\n@media (min-width: 1px) { f { g: h } }\n',
        '$map: (\n  a: 1,\n  b: (c: d)\n);\n@x : 1;$y\t : 2;$ z',
        'a\u00a0b\u2028c\fd\v\ufeff',
        '#{$a + "}"} @{b} url( "c" ) url( d e ) URL(f',
        '/* beautify ignore:start */ {{{ " /* beautify ignore:end */ a',
        'a::b{c:"d\\"e\nf\'g',
        '"\\', 'url(\\', '$a\\: \\', '\\', '/', '/*', '//', '#', '@', '$', '@{', '#{', '"'
      ].forEach(function(input) {
        assert.strictEqual(tokenize(input).map(function(token) {
          return token.full_whitespace_before + token.text;
        }).join(''), input);
      });
    });
  });

  describe('whitespace', function() {
    it('should be kept complete, and as the part after the last newline', function() {
      var token = tokenize('a \n\t\n  b')[1];
      assert.strictEqual(token.full_whitespace_before, ' \n\t\n  ');
      assert.strictEqual(token.whitespace_before, '  ');
      assert.strictEqual(token.newlines, 2);
    });

    it('should include unicode whitespace, but only count newlines', function() {
      var token = tokenize('a\u00a0\u2028\f\nb')[1];
      assert.strictEqual(token.full_whitespace_before, '\u00a0\u2028\f\n');
      assert.strictEqual(token.newlines, 1);
    });
  });

  describe('comments', function() {
    it('should end at the delimiter, the end of the line or the end of the input', function() {
      assert.deepStrictEqual(summarize('/* a\n{ */b// c }\nd/*/'), [
        [TOKEN.BLOCK_COMMENT, '/* a\n{ */'],
        [TOKEN.WORD, 'b'],
        [TOKEN.COMMENT, '// c }'],
        [TOKEN.WORD, 'd'],
        [TOKEN.BLOCK_COMMENT, '/*/']
      ]);
    });

    it('should include everything that is ignored by a directive', function() {
      var ignored = '/* beautify ignore:start */ a { " /* beautify ignore:end */';
      var tokens = tokenize(ignored + ' b');
      assert.strictEqual(tokens[0].type, TOKEN.BLOCK_COMMENT);
      assert.strictEqual(tokens[0].text, ignored);
      assert.strictEqual(tokens[0].directives.ignore, 'start');
      assert.strictEqual(tokens[1].text, 'b');
    });
  });

  describe('strings', function() {
    it('should skip escapes and other quotes', function() {
      assert.deepStrictEqual(summarize('"a\\"\'b"\'"\''), [
        [TOKEN.STRING, '"a\\"\'b"'],
        [TOKEN.STRING, '\'"\'']
      ]);
    });
  });

  describe('words', function() {
    it('should include escaped characters', function() {
      assert.deepStrictEqual(summarize('.a\\:b\\ c\\{\\\\d'), [
        [TOKEN.WORD, '.a\\:b\\ c\\{\\\\d']
      ]);
    });

    it('should include "/" and "#" unless they start another token', function() {
      assert.deepStrictEqual(summarize('a/b#c#{d}e/*f*/'), [
        [TOKEN.WORD, 'a/b#c'],
        [TOKEN.INTERPOLATION, '#{d}'],
        [TOKEN.WORD, 'e'],
        [TOKEN.BLOCK_COMMENT, '/*f*/']
      ]);
    });
  });

  describe('urls', function() {
    it('should be one token if not quoted', function() {
      assert.deepStrictEqual(summarize('URL( data:a;b,c//d{ )e'), [
        [TOKEN.WORD, 'URL'],
        [TOKEN.URL_OPEN, '('],
        [TOKEN.URL, 'data:a;b,c//d{ )'],
        [TOKEN.WORD, 'e']
      ]);
    });

    it('should be a string if quoted', function() {
      assert.deepStrictEqual(summarize('url("a")'), [
        [TOKEN.WORD, 'url'],
        [TOKEN.URL_OPEN, '('],
        [TOKEN.STRING, '"a"'],
        [TOKEN.PAREN_CLOSE, ')']
      ]);
    });

    it('should need the parenthesis directly after the name', function() {
      assert.deepStrictEqual(summarize('url (a)'), [
        [TOKEN.WORD, 'url'],
        [TOKEN.PAREN_OPEN, '('],
        [TOKEN.WORD, 'a'],
        [TOKEN.PAREN_CLOSE, ')']
      ]);
    });
  });

  describe('variables and at-rules', function() {
    function names(input) {
      return tokenize(input).filter(function(token) {
        return token.type === TOKEN.VARIABLE || token.type === TOKEN.AT_KEYWORD;
      }).map(function(token) {
        return [token.text, token.delimited];
      });
    }

    it('should include the name, whatever follows it', function() {
      assert.deepStrictEqual(names('@media(a) @font-face{} @iterator, @a$b; $c'), [
        ['@media', false],
        ['@font-face', false],
        ['@iterator', false],
        ['@a', false],
        ['$b', false],
        ['$c', false]
      ]);
    });

    it('should be only the first character if there is no name', function() {
      assert.deepStrictEqual(names('$( @>a; $"b" @'), [
        ['$', false],
        ['@', false],
        ['$', false],
        ['@', false]
      ]);
    });

    it('should look for each delimiter again after the previous one', function() {
      // "$b" has the same delimiter as "$a", the names after it do not
      assert.deepStrictEqual(names('$a$b;$c: $d$e,$f g'), [
        ['$a', false],
        ['$b', false],
        ['$c:', true],
        ['$d', false],
        ['$e', false],
        ['$f', true]
      ]);
      // whitespace and other tokens before the delimiter
      assert.deepStrictEqual(names('$a\n+\n$b;\n$c d'), [
        ['$a', false],
        ['$b', false],
        ['$c', true]
      ]);
    });

    it('should be delimited if a space or colon follows the name', function() {
      assert.deepStrictEqual(summarize('$a: @b : @media c'), [
        [TOKEN.VARIABLE, '$a:'],
        [TOKEN.AT_KEYWORD, '@b'],
        [TOKEN.COLON, ':'],
        [TOKEN.AT_KEYWORD, '@media'],
        [TOKEN.WORD, 'c']
      ]);
    });

    it('should leave whitespace after the name for the next token', function() {
      var tokens = tokenize('$a \n b');
      assert.strictEqual(tokens[0].text, '$a');
      assert.strictEqual(tokens[1].full_whitespace_before, ' \n ');
      assert.strictEqual(tokens[1].newlines, 1);
    });
  });

  describe('block_ahead', function() {
    function blocks_ahead(input) {
      return find(tokenize(input), TOKEN.COLON).map(function(token) {
        return token.block_ahead;
      });
    }

    it('should be true only for colons before a block opens', function() {
      assert.deepStrictEqual(blocks_ahead('a:b{c:d;e:f(g) h{i:j}}k:l'), [true, false, true, false, false]);
    });

    it('should be false if a parenthesis closes first', function() {
      assert.deepStrictEqual(blocks_ahead('(a:b){ :not(c){ (d:e(f)){'), [false, true, false]);
    });
  });

  describe('open and close tokens', function() {
    // Lists [text of the opening token, text of the closing token or null]
    function pairs(input) {
      return tokenize(input).filter(function(token) {
        return token.closed || /^[{([]$/.test(token.text);
      }).map(function(token) {
        if (token.closed) {
          assert.strictEqual(token.closed.opened, token);
          assert.strictEqual(token.closed.parent, token.parent);
        }
        return [token.text, token.closed && token.closed.text];
      });
    }

    function parent_of(input, text) {
      var token = tokenize(input).filter(function(token) {
        return token.text === text;
      })[0];
      return token.parent && token.parent.text;
    }

    it('should be linked to each other', function() {
      assert.deepStrictEqual(pairs('a{b:c(d[e])}'), [
        ['{', '}'],
        ['(', ')'],
        ['[', ']']
      ]);
    });

    it('should be the parent of the tokens between them', function() {
      assert.strictEqual(parent_of('a{b(c)}', 'a'), null);
      assert.strictEqual(parent_of('a{b(c)}', 'b'), '{');
      assert.strictEqual(parent_of('a{b(c)}', 'c'), '(');
      assert.strictEqual(parent_of('a{b(c)d}', 'd'), '{');
      assert.strictEqual(parent_of('a{b(c)}d', 'd'), null);
    });

    it('should pair quoted and unquoted urls', function() {
      assert.deepStrictEqual(pairs('(url("a"))'), [
        ['(', ')'],
        ['(', ')']
      ]);
      assert.deepStrictEqual(pairs('(url(a))'), [
        ['(', ')'],
        ['(', 'a)']
      ]);
      assert.strictEqual(parent_of('{url(a) b', 'b'), '{');
      assert.strictEqual(parent_of('{url("a") b', 'b'), '{');
    });

    it('should end a url without a closing parenthesis at the end of the line', function() {
      assert.deepStrictEqual(pairs('{url(a\nb}'), [
        ['{', '}'],
        ['(', 'a\n']
      ]);
    });

    it('should ignore closing tokens that do not match', function() {
      assert.deepStrictEqual(pairs(')}](a}])'), [
        ['(', ')']
      ]);
    });

    it('should not close the tokens around an unclosed one', function() {
      assert.deepStrictEqual(pairs('{(a}[b]'), [
        ['{', null],
        ['(', null],
        ['[', ']']
      ]);
      assert.strictEqual(parent_of('{(a}b', 'b'), '(');
    });
  });

  // These describe what the tokenizer does now, not what it should do. They look like
  // bugs that are kept to not change the output. When one is fixed, change its test.
  describe('kept quirks', function() {
    it('should include the newline in a string that is not closed', function() {
      assert.deepStrictEqual(summarize('"a\\\nb\nc'), [
        [TOKEN.STRING, '"a\\\nb\n'],
        [TOKEN.WORD, 'c']
      ]);
    });

    it('should report a backslash at the end of the input', function() {
      assert.strictEqual(tokenize('"a\\')[0].incomplete_escape, true);
      assert.strictEqual(tokenize('"a\\\\')[0].incomplete_escape, false);
    });

    it('should end an interpolation at a brace inside a string', function() {
      assert.deepStrictEqual(summarize('#{"}"}')[0], [TOKEN.INTERPOLATION, '#{"}']);
    });

    it('should read a url after any name that ends in url', function() {
      assert.deepStrictEqual(summarize('curl(a b)'), [
        [TOKEN.WORD, 'curl'],
        [TOKEN.URL_OPEN, '('],
        [TOKEN.URL, 'a b)']
      ]);
    });

    it('should include operators in a delimited name', function() {
      assert.deepStrictEqual(summarize('$a>$b c'), [
        [TOKEN.VARIABLE, '$a>$b'],
        [TOKEN.WORD, 'c']
      ]);
    });

    it('should find a block ahead inside a string, but not directly after the colon', function() {
      assert.strictEqual(find(tokenize('a:"{"'), TOKEN.COLON)[0].block_ahead, true);
      assert.strictEqual(find(tokenize('a:{'), TOKEN.COLON)[0].block_ahead, false);
      assert.strictEqual(find(tokenize('a: {'), TOKEN.COLON)[0].block_ahead, true);
    });
  });
});
