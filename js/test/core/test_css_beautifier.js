/*jshint mocha:true */
'use strict';

var assert = require('assert');
var beautify = require('../../src/css/index');

// Most tests of the css output are in test/data/css/tests.js, which also generates the tests
// for python. The ones here are only for javascript, until python uses the same tokenizer.
function check(input, output, options) {
  assert.strictEqual(beautify(input, options), output);
  assert.strictEqual(beautify(output, options), output, 'the output should not change again');
}

describe('CSS Beautifier', function() {
  describe('interpolations', function() {
    it('should end at their own closing brace', function() {
      check('a{b:#{"}"};c:d}', 'a {\n    b: #{"}"};\n    c: d\n}');
      check('a{b:#{f(#{$c})};c:d}', 'a {\n    b: #{f(#{$c})};\n    c: d\n}');
    });

    it('should be kept as they are if they have more than one line', function() {
      check('a{b:#{f(\n  $c\n)};c:d}', 'a {\n    b: #{f(\n  $c\n)};\n    c: d\n}');
    });
  });

  describe('braces and semicolons that are only text', function() {
    it('should not turn a property into a selector', function() {
      check('a{b:"{";c:d}', 'a {\n    b: "{";\n    c: d\n}');
      check('a{b:#{$c}px;d:e}', 'a {\n    b: #{$c}px;\n    d: e\n}');
      check('a{b:/* { */ c}', 'a {\n    b:\n        /* { */\n        c\n}');
      check('a{b:c(#{$d}), e(f);}', 'a {\n    b: c(#{$d}), e(f);\n}');
      // This used to remove the space
      check("a {\n    b: ~'c(@{d})';\n}", "a {\n    b: ~'c(@{d})';\n}");
    });

    it('should not turn a selector into a property', function() {
      check('a{b:not([c=";"]){d:e}}', 'a {\n    b:not([c=";"]) {\n        d: e\n    }\n}');
    });

    it('should count in an ignored region', function() {
      var ignored = '/* beautify ignore:start */ { /* beautify ignore:end */';
      assert.strictEqual(beautify('a{b:c ' + ignored + ' d}'), 'a {\n    b:c\n    ' + ignored + '\n    d\n}');
    });
  });

  describe('names that only end in a known name', function() {
    it('should not be treated as urls', function() {
      check('a{b:curl($c,$d)}', 'a {\n    b: curl($c, $d)\n}');
    });

    it('should not be treated as the scss keyword "with"', function() {
      check('a{b:starts-with($c)}', 'a {\n    b: starts-with($c)\n}');
      check('@use "a" with($b: 1);', '@use "a" with ($b: 1);');
    });
  });

  describe('at-rules', function() {
    it('should not include the properties of javascript objects', function() {
      check('@toString a{b:c}', '@toString a {\n    b: c\n}');
    });

    it('should be formatted like others if they have an unquoted url', function() {
      check('@document url(http://a){b{c:d}}', '@document url(http://a) {\n    b {\n        c: d\n    }\n}');
    });
  });

  describe('urls', function() {
    it('should lose the whitespace around their content, whether quoted or not', function() {
      check('a{b:url(  c  )}', 'a {\n    b: url(c)\n}');
      check('a{b:url(  "c"  )}', 'a {\n    b: url("c")\n}');
      check('a{b:url(c\n  )}', 'a {\n    b: url(c)\n}');
    });

    it('should not have their content changed', function() {
      check('a{b:url(data:c/d;e,f//g{  h)}', 'a {\n    b: url(data:c/d;e,f//g{  h)\n}');
    });
  });

  describe('"$" and "@" without a name', function() {
    it('should not be treated as variables or at-rules', function() {
      check('@:/', '@:/');
      check('a{b:c($ )}', 'a {\n    b: c($)\n}');
    });
  });

  describe('escaped characters', function() {
    it('should not be treated as punctuation or whitespace', function() {
      check('.a\\ :hover{b:c}', '.a\\ :hover {\n    b: c\n}');
      check('a{$b\\  c}', 'a {\n    $b\\  c\n}');
      check('a{b\\&:c}', 'a {\n    b\\&: c\n}');
      check('a{b:c\\\\!important}', 'a {\n    b: c\\\\ !important\n}');
      check('url(\\)a,b)', 'url(\\)a,b)');
    });
  });

  describe('a "/" after a semicolon', function() {
    it('should start a new line, unless it starts a comment', function() {
      check('a{b:c;/deep/ d{e:f}}', 'a {\n    b: c;\n\n    /deep/ d {\n        e: f\n    }\n}');
      check('a{b:c;// d\n}', 'a {\n    b: c; // d\n}');
    });
  });

  describe('source that is cut off', function() {
    it('should not add text after a backslash at the end', function() {
      check('a{b:"c\\', 'a {\n    b: "c\\');
      check('#{\\', '#{\\');
    });

    it('should indent the line after an unclosed string, and add no empty line', function() {
      check("a{b:'c\n}", "a {\n    b: 'c\n}");
      check("a{b:'c\nd}", "a {\n    b: 'c\n        d\n}");
    });

    it('should treat an unclosed url like any other unclosed parenthesis', function() {
      check('a{b:c(d\ne}', 'a {\n    b: c(d e\n    }');
      check('a{b:url(d\ne}', 'a {\n    b: url(d e\n    }');
    });
  });

  // These describe what the beautifier does now, not what it should do. When one of these is
  // fixed, change its test. See also the comments marked QUIRK in js/src/css/beautifier.js.
  describe('kept quirks', function() {
    it('should not format names that are followed by other characters', function() {
      check('@if $a>$b {}', '@if $a>$b {}', {
        space_around_combinator: true
      });
    });

    it('should treat at-rules without a space after the name as not nested', function() {
      check('@media (a){b:c}', '@media (a) {\n    b:c\n}');
      check('@media(a){b:c}', '@media(a) {\n    b: c\n}');
    });

    it('should add a space after a string', function() {
      check('a{b:"c"+d}', 'a {\n    b: "c" +d\n}');
    });

    it('should keep a space after "!"', function() {
      check('a{b:c ! important}', 'a {\n    b: c ! important\n}');
    });

    it('should format any property that ends in grid-template as a grid', function() {
      check('a{my-grid-template:b\nc}', 'a {\n    my-grid-template: b\n        c\n}');
    });

    it('should join lines after "[" and before "]"', function() {
      check('$a: [\nb,\nc\n];', '$a: [ b,\n    c];');
    });
  });
});
