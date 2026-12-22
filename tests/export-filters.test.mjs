import test from 'node:test';
import assert from 'node:assert/strict';
import { filterMarkdown, dropProjectSeparators } from '../src/sidebar/export-filters.js';

const all = { stripComments: true, stripFlags: true, includeTabs: false };
const comments = { stripComments: true };
const flags = { stripFlags: true };

test('with nothing left out the text is untouched', () => {
  const src = '# T\n%% c %%\n\n---Tab---\n\na ==F== {>x<a1} `==y==`\n\n\n\n```js\na == b == c\n```\n---% rest\nend\n\n[>a1]: Jo: hi %%cmnt id=1%%\n';
  assert.equal(filterMarkdown(src, { includeTabs: true }), src);
});

test('comments: inline, on their own line, across lines', () => {
  assert.equal(filterMarkdown('before %% note %% after', comments), 'before after');
  assert.equal(filterMarkdown('# T\n%% sub %%\n\nText', comments), '# T\n\nText');
  assert.equal(filterMarkdown('one\n\n%% a\nb %%\n\ntwo', comments), 'one\n\ntwo');
  assert.equal(filterMarkdown('%% a %%\n\none\n%% b %%', comments), 'one\n');
});

test('an escaped or unclosed %% is not a comment', () => {
  assert.equal(filterMarkdown('a %%% b', comments), 'a %%% b');
  assert.equal(filterMarkdown('a %% b', comments), 'a %% b');
});

test('---% stops at the end of its own document', () => {
  const src = 'one\n---% draft\ngone\n---ennous-separator---\ntwo';
  assert.equal(dropProjectSeparators(filterMarkdown(src, comments)), 'one\n\ntwo');
});

test('imported Google Docs comments leave their prose', () => {
  const src = 'x {>said this<a1} y\n\n[>a1]: Jo: really? %%cmnt id=AA%%\n  more of it\n\nz';
  assert.equal(filterMarkdown(src, comments), 'x said this y\n\n\nz');
});

test('flags go, setext rules and lone == stay', () => {
  assert.equal(filterMarkdown('text ==MISSING: a thing== more', flags), 'text more');
  assert.equal(filterMarkdown('a ==x = y== b', flags), 'a b');
  assert.equal(filterMarkdown('Title\n=====\n\na == b', flags), 'Title\n=====\n\na == b');
});

test('tab markers drop with their line, rules stay', () => {
  assert.equal(filterMarkdown('a\n\n---Intro---\n\nb\n\n---\n\n---P---/---C---\nc', { includeTabs: false }), 'a\n\nb\n\n---\n\nc');
});

test('code is left alone, unless a comment holds it', () => {
  const code = 'if `a ==b== c`\n\n```\nx == y == z %% k %%\n---Tab---\n---%\n```\n\nend';
  assert.equal(filterMarkdown(code, all), code);
  assert.equal(filterMarkdown('a %% see `x` %% b', all), 'a b');
});
