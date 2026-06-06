'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, keys, isEmpty, compare, generate } = require('../src/index.js');

test('parse: classifies kv, comment, blank and other lines', () => {
  const entries = parse('# a comment\n\nFOO=bar\nnot a kv line\n');
  const types = entries.map((e) => e.type);
  assert.deepEqual(types, ['comment', 'blank', 'kv', 'other']);
  const kv = entries.find((e) => e.type === 'kv');
  assert.equal(kv.key, 'FOO');
  assert.equal(kv.value, 'bar');
  assert.equal(kv.lineNo, 3);
});

test('parse: handles export prefix and quoted values', () => {
  const entries = parse('export TOKEN="abc"\nNAME=\'Jane Doe\'\n');
  assert.equal(entries[0].key, 'TOKEN');
  assert.equal(entries[0].exported, true);
  assert.equal(entries[0].value, '"abc"');
  assert.equal(entries[1].key, 'NAME');
  assert.equal(entries[1].value, "'Jane Doe'");
});

test('parse: a value containing = keeps everything after the first =', () => {
  const entries = parse('DATABASE_URL=postgres://u:p@host/db?ssl=true\n');
  assert.equal(entries[0].key, 'DATABASE_URL');
  assert.equal(entries[0].value, 'postgres://u:p@host/db?ssl=true');
});

test('parse: rejects invalid keys as other (does not throw)', () => {
  const entries = parse('1BAD=x\nGOOD=y\n=novalue\n');
  assert.equal(entries[0].type, 'other');
  assert.equal(entries[1].type, 'kv');
  assert.equal(entries[2].type, 'other');
});

test('keys: returns kv keys in first-seen order, deduped', () => {
  const entries = parse('A=1\nB=2\nA=3\nC=4\n');
  assert.deepEqual(keys(entries), ['A', 'B', 'C']);
});

test('isEmpty: blank and empty-quote values are empty; others are not', () => {
  assert.equal(isEmpty(''), true);
  assert.equal(isEmpty('""'), true);
  assert.equal(isEmpty("''"), true);
  assert.equal(isEmpty('  "" '), true);
  assert.equal(isEmpty('x'), false);
  assert.equal(isEmpty('"x"'), false);
});

test('compare: reports both drift directions and matches', () => {
  const env = 'A=1\nB=2\nC=3\n';
  const example = 'A=\nB=\nD=\n';
  const r = compare(env, example);
  assert.deepEqual(r.missingInExample, ['C']);
  assert.deepEqual(r.missingInEnv, ['D']);
  assert.deepEqual(r.matched, ['A', 'B']);
});

test('compare: identical key sets are in sync', () => {
  const r = compare('A=1\nB=2\n', 'A=\nB=\n');
  assert.equal(r.missingInExample.length, 0);
  assert.equal(r.missingInEnv.length, 0);
  assert.deepEqual(r.matched, ['A', 'B']);
});

test('compare: ignore excludes keys from every direction', () => {
  const r = compare('A=1\nSECRET=2\n', 'A=\n', { ignore: ['SECRET'] });
  assert.deepEqual(r.missingInExample, []);
});

test('compare: emptyInEnv lists keys with blank values', () => {
  const r = compare('A=1\nB=\nC=""\n', 'A=\nB=\nC=\n');
  assert.deepEqual(r.emptyInEnv, ['B', 'C']);
});

test('generate: fresh example mirrors structure and blanks values', () => {
  const env = '# Database\nDATABASE_URL=postgres://secret\n\nAPI_KEY=sk-live-123\n';
  const { content, added } = generate(env, null);
  assert.deepEqual(added, ['DATABASE_URL', 'API_KEY']);
  assert.equal(content, '# Database\nDATABASE_URL=\n\nAPI_KEY=\n');
  // No secret values leak through.
  assert.ok(!content.includes('secret'));
  assert.ok(!content.includes('sk-live-123'));
});

test('generate: placeholder is used for blanked values', () => {
  const { content } = generate('A=1\n', null, { placeholder: 'changeme' });
  assert.equal(content, 'A=changeme\n');
});

test('generate: merge keeps existing example and appends new keys', () => {
  const env = 'A=1\nB=2\nC=3\n';
  const example = '# curated\nA=keep-me\nB=\n';
  const { content, added, removed } = generate(env, example);
  assert.deepEqual(added, ['C']);
  assert.deepEqual(removed, []);
  assert.ok(content.includes('A=keep-me'), 'existing placeholder preserved');
  assert.ok(content.includes('# curated'), 'existing comment preserved');
  assert.ok(content.includes('# Added by envsync'));
  assert.ok(content.includes('C='));
});

test('generate: prune removes keys absent from .env', () => {
  const env = 'A=1\n';
  const example = 'A=\nSTALE=\n';
  const { content, removed } = generate(env, example, { prune: true });
  assert.deepEqual(removed, ['STALE']);
  assert.ok(!content.includes('STALE'));
});

test('generate: without prune, stale example keys are retained', () => {
  const { content, removed } = generate('A=1\n', 'A=\nSTALE=\n');
  assert.deepEqual(removed, []);
  assert.ok(content.includes('STALE'));
});

test('generate: force rebuilds from .env, discarding existing layout', () => {
  const env = 'A=1\nB=2\n';
  const example = '# old\nZ=\n';
  const { content } = generate(env, example, { force: true });
  assert.equal(content, 'A=\nB=\n');
});

test('generate: preserves export prefix when blanking', () => {
  const { content } = generate('export A=1\n', null);
  assert.equal(content, 'export A=\n');
});
