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
        [TOKEN.WORD, 'a'],
        [TOKEN.OPERATOR, '*'],
        [TOKEN.EQUALS, '='],
        [TOKEN.STRING, '"b"'],
        [TOKEN.BRACKET_CLOSE, ']']
      ]);
    });

    it('should split every kind of operator into single characters', function() {
      ['>', '<', '+', '~', '*', '/', '^', '|', '$'].forEach(function(operator) {
        assert.deepStrictEqual(summarize('a' + operator + '=1'), [
          [TOKEN.WORD, 'a'],
          [TOKEN.OPERATOR, operator],
          [TOKEN.EQUALS, '='],
          [TOKEN.WORD, '1']
        ]);
      });
    });

    it('should split the parent selector from what follows it', function() {
      assert.deepStrictEqual(summarize('&-b &:c'), [
        [TOKEN.PARENT_SELECTOR, '&'],
        [TOKEN.WORD, '-b'],
        [TOKEN.PARENT_SELECTOR, '&'],
        [TOKEN.COLON, ':'],
        [TOKEN.WORD, 'c']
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

    it('should be cut off by a newline that is not escaped', function() {
      assert.deepStrictEqual(summarize('"a\\\nb\nc'), [
        [TOKEN.STRING, '"a\\\nb'],
        [TOKEN.WORD, 'c']
      ]);
      assert.strictEqual(tokenize('"a\n b')[1].full_whitespace_before, '\n ');
    });

    it('should end at the end of the input', function() {
      assert.deepStrictEqual(summarize('"a'), [
        [TOKEN.STRING, '"a']
      ]);
      assert.deepStrictEqual(summarize('"a\\'), [
        [TOKEN.STRING, '"a\\']
      ]);
    });
  });

  describe('words', function() {
    it('should include escaped characters', function() {
      assert.deepStrictEqual(summarize('.a\\:b\\ c\\{\\\\d'), [
        [TOKEN.WORD, '.a\\:b\\ c\\{\\\\d']
      ]);
    });

    it('should include "#" unless it opens an interpolation', function() {
      assert.deepStrictEqual(summarize('b#c#{'), [
        [TOKEN.WORD, 'b#c'],
        [TOKEN.INTERPOLATION_OPEN, '#{']
      ]);
    });
  });

  describe('interpolations', function() {
    it('should be split like any other source', function() {
      assert.deepStrictEqual(summarize('a-#{$b + "}"}-c @{d}'), [
        [TOKEN.WORD, 'a-'],
        [TOKEN.INTERPOLATION_OPEN, '#{'],
        [TOKEN.VARIABLE, '$b'],
        [TOKEN.OPERATOR, '+'],
        [TOKEN.STRING, '"}"'],
        [TOKEN.INTERPOLATION_CLOSE, '}'],
        [TOKEN.WORD, '-c'],
        [TOKEN.INTERPOLATION_OPEN, '@{'],
        [TOKEN.WORD, 'd'],
        [TOKEN.INTERPOLATION_CLOSE, '}']
      ]);
    });

    it('should be able to contain other interpolations and newlines', function() {
      var tokens = tokenize('{#{a\n#{b}}}');
      assert.deepStrictEqual(tokens.map(function(token) {
        return token.type;
      }), [
        TOKEN.BLOCK_OPEN, TOKEN.INTERPOLATION_OPEN, TOKEN.WORD, TOKEN.INTERPOLATION_OPEN, TOKEN.WORD,
        TOKEN.INTERPOLATION_CLOSE, TOKEN.INTERPOLATION_CLOSE, TOKEN.BLOCK_CLOSE, TOKEN.EOF
      ]);
      assert.strictEqual(tokens[1].closed, tokens[6]);
      assert.strictEqual(tokens[3].closed, tokens[5]);
      assert.strictEqual(tokens[4].parent, tokens[3]);
    });
  });

  describe('urls', function() {
    it('should have their unquoted content in one token', function() {
      assert.deepStrictEqual(summarize('URL( data:a;b,c//d{ )e'), [
        [TOKEN.WORD, 'URL'],
        [TOKEN.PAREN_OPEN, '('],
        [TOKEN.WORD, 'data:a;b,c//d{'],
        [TOKEN.PAREN_CLOSE, ')'],
        [TOKEN.WORD, 'e']
      ]);
      assert.strictEqual(tokenize('url(a )')[3].full_whitespace_before, ' ');
    });

    it('should skip escapes, and keep escaped whitespace at the end', function() {
      assert.strictEqual(tokenize('url(\\)a\\)b)')[2].text, '\\)a\\)b');
      assert.strictEqual(tokenize('url(a\\  )')[2].text, 'a\\ ');
    });

    it('should be cut off by a newline', function() {
      assert.deepStrictEqual(summarize('url(a \n;b'), [
        [TOKEN.WORD, 'url'],
        [TOKEN.PAREN_OPEN, '('],
        [TOKEN.WORD, 'a'],
        [TOKEN.SEMICOLON, ';'],
        [TOKEN.WORD, 'b']
      ]);
    });

    it('should be a string if quoted', function() {
      assert.deepStrictEqual(summarize('url("a")'), [
        [TOKEN.WORD, 'url'],
        [TOKEN.PAREN_OPEN, '('],
        [TOKEN.STRING, '"a"'],
        [TOKEN.PAREN_CLOSE, ')']
      ]);
    });

    it('should need the name "url" directly before the parenthesis', function() {
      assert.strictEqual(find(tokenize('url(a;b)'), TOKEN.SEMICOLON).length, 0);
      ['url (a;b)', 'curl(a;b)', 'my-url(a;b)', '$url(a;b)', '@url(a;b)', '.url(a;b)'].forEach(function(input) {
        assert.strictEqual(find(tokenize(input), TOKEN.SEMICOLON).length, 1, input);
      });
    });
  });

  describe('variables and at-rules', function() {
    it('should be only the name, whatever follows it', function() {
      assert.deepStrictEqual(summarize('$a: @b : $c>$d @media(@e, $f; $g.h'), [
        [TOKEN.VARIABLE, '$a'],
        [TOKEN.COLON, ':'],
        [TOKEN.AT_KEYWORD, '@b'],
        [TOKEN.COLON, ':'],
        [TOKEN.VARIABLE, '$c'],
        [TOKEN.OPERATOR, '>'],
        [TOKEN.VARIABLE, '$d'],
        [TOKEN.AT_KEYWORD, '@media'],
        [TOKEN.PAREN_OPEN, '('],
        [TOKEN.AT_KEYWORD, '@e'],
        [TOKEN.COMMA, ','],
        [TOKEN.VARIABLE, '$f'],
        [TOKEN.SEMICOLON, ';'],
        [TOKEN.VARIABLE, '$g'],
        [TOKEN.WORD, '.h']
      ]);
    });

    it('should include "-", "_", digits, other letters and escapes in the name', function() {
      ['$a-b_c1', '@font-face', '$\u00e9\ud83d\ude00', '$a\\:b'].forEach(function(name) {
        assert.strictEqual(tokenize(name + '%')[0].text, name);
      });
    });

    it('should not have a name in "$=" or before other punctuation', function() {
      assert.deepStrictEqual(summarize('a$=b $( @, @@c'), [
        [TOKEN.WORD, 'a'],
        [TOKEN.OPERATOR, '$'],
        [TOKEN.EQUALS, '='],
        [TOKEN.WORD, 'b'],
        [TOKEN.OPERATOR, '$'],
        [TOKEN.PAREN_OPEN, '('],
        [TOKEN.UNKNOWN, '@'],
        [TOKEN.COMMA, ','],
        [TOKEN.UNKNOWN, '@'],
        [TOKEN.AT_KEYWORD, '@c']
      ]);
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

    it('should include the parentheses of urls', function() {
      assert.deepStrictEqual(pairs('(url("a"))'), [
        ['(', ')'],
        ['(', ')']
      ]);
      assert.deepStrictEqual(pairs('(url(a))'), [
        ['(', ')'],
        ['(', ')']
      ]);
      assert.strictEqual(parent_of('{url(a) b', 'a'), '(');
      assert.strictEqual(parent_of('{url(a) b', 'b'), '{');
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
});
