'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BIN = path.join(__dirname, '..', 'bin', 'envsync.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'envsync-'));
}

// Run the CLI in a throwaway directory. Returns { status, stdout, stderr }.
function run(dir, args) {
  const res = spawnSync(process.execPath, [BIN, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

test('check: exit 0 and "In sync" when key sets match', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\nB=2\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'A=\nB=\n');
  const r = run(dir, ['check']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /In sync/);
});

test('check: exit 1 and lists undocumented key on drift', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\nB=2\nSECRET=3\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'A=\nB=\n');
  const r = run(dir, []); // default command is check
  assert.equal(r.status, 1);
  assert.match(r.stdout, /SECRET/);
  assert.match(r.stdout, /Drift detected/);
});

test('check: --json emits machine-readable result', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\nNEW=2\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'A=\n');
  const r = run(dir, ['check', '--json']);
  assert.equal(r.status, 1);
  const data = JSON.parse(r.stdout);
  assert.equal(data.inSync, false);
  assert.deepEqual(data.missingInExample, ['NEW']);
});

test('check: --ignore drops a key from the comparison', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\nSECRET=2\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'A=\n');
  const r = run(dir, ['check', '--ignore', 'SECRET']);
  assert.equal(r.status, 0);
});

test('check: missing example file exits 1 with guidance', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\n');
  const r = run(dir, ['check']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not found/);
});

test('check: missing env file is a usage error (exit 2)', () => {
  const dir = tmpdir();
  const r = run(dir, ['check']);
  assert.equal(r.status, 2);
});

test('gen: creates .env.example from .env with blanked values', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'API_KEY=sk-live-secret\nDB=postgres://x\n');
  const r = run(dir, ['gen']);
  assert.equal(r.status, 0);
  const written = fs.readFileSync(path.join(dir, '.env.example'), 'utf8');
  assert.equal(written, 'API_KEY=\nDB=\n');
  assert.ok(!written.includes('secret'));
});

test('gen: --dry-run reports staleness without writing (exit 1)', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\nB=2\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'A=\n');
  const r = run(dir, ['gen', '--dry-run']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /out of date/);
  // File must be untouched.
  assert.equal(fs.readFileSync(path.join(dir, '.env.example'), 'utf8'), 'A=\n');
});

test('gen: up-to-date example exits 0 and writes nothing new', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\n');
  fs.writeFileSync(path.join(dir, '.env.example'), 'A=\n');
  const r = run(dir, ['gen']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /up to date/);
});

test('--version prints the package version', () => {
  const dir = tmpdir();
  const r = run(dir, ['--version']);
  assert.equal(r.status, 0);
  assert.match(r.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('--help prints usage', () => {
  const dir = tmpdir();
  const r = run(dir, ['--help']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /USAGE/);
});

test('unknown command exits 2', () => {
  const dir = tmpdir();
  const r = run(dir, ['frobnicate']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown command/);
});
