'use strict';

/**
 * envsync core — zero-dependency parsing and comparison of dotenv files.
 *
 * Exposed as a small programmatic API so it can be reused in scripts and
 * exercised by the test suite. Nothing in here touches the filesystem or
 * the process: pass strings in, get plain data out.
 */

// A valid env key: starts with a letter or underscore, then word characters.
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Parse the contents of a .env file into an ordered list of entries.
 *
 * Each entry is one of:
 *   { type: 'kv', key, value, exported, raw, lineNo }
 *   { type: 'comment', raw, lineNo }
 *   { type: 'blank', raw, lineNo }
 *   { type: 'other', raw, lineNo }   // a line we could not interpret
 *
 * The parser is intentionally lenient and never throws. Anything it does not
 * understand is preserved verbatim as an 'other' entry, so callers can keep
 * the original formatting when rewriting a file.
 *
 * @param {string} content
 * @returns {Array<object>}
 */
function parse(content) {
  const entries = [];
  const lines = String(content).split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();

    if (trimmed === '') { entries.push({ type: 'blank', raw, lineNo }); continue; }
    if (trimmed[0] === '#') { entries.push({ type: 'comment', raw, lineNo }); continue; }

    // Allow a leading `export ` (shell-style .env files).
    let body = trimmed;
    let exported = false;
    const exp = body.match(/^export\s+([\s\S]*)$/);
    if (exp) { exported = true; body = exp[1]; }

    const eq = body.indexOf('=');
    if (eq === -1) { entries.push({ type: 'other', raw, lineNo }); continue; }

    const key = body.slice(0, eq).trim();
    if (!KEY_RE.test(key)) { entries.push({ type: 'other', raw, lineNo }); continue; }

    const value = body.slice(eq + 1).trim();
    entries.push({ type: 'kv', key, value, exported, raw, lineNo });
  }

  // Drop the single trailing blank produced by a file's final newline so that
  // generate() can round-trip without piling up empty lines.
  if (entries.length) {
    const last = entries[entries.length - 1];
    if (last.type === 'blank' && last.raw === '') entries.pop();
  }

  return entries;
}

/**
 * Return unique kv keys in first-seen order.
 * @param {Array<object>} entries
 * @returns {string[]}
 */
function keys(entries) {
  const seen = new Set();
  const out = [];
  for (const e of entries) {
    if (e.type === 'kv' && !seen.has(e.key)) { seen.add(e.key); out.push(e.key); }
  }
  return out;
}

/**
 * Is a parsed value effectively empty? Treats `KEY=`, `KEY=""` and `KEY=''`
 * (with optional surrounding whitespace) as empty.
 * @param {string} value
 * @returns {boolean}
 */
function isEmpty(value) {
  const v = String(value).trim();
  if (v === '') return true;
  const m = v.match(/^(['"])([\s\S]*)\1$/);
  if (m) return m[2] === '';
  return false;
}

/**
 * Compare a .env against a .env.example. Pure — no IO, no exit.
 *
 * @param {string} envContent
 * @param {string} exampleContent
 * @param {{ignore?: string[]}} [opts]
 * @returns {{
 *   env: string[], example: string[], matched: string[],
 *   missingInExample: string[], missingInEnv: string[], emptyInEnv: string[]
 * }}
 */
function compare(envContent, exampleContent, opts = {}) {
  const ignore = new Set(opts.ignore || []);
  const envEntries = parse(envContent);
  const exEntries = parse(exampleContent);

  const envKeys = keys(envEntries).filter((k) => !ignore.has(k));
  const exKeys = keys(exEntries).filter((k) => !ignore.has(k));
  const envSet = new Set(envKeys);
  const exSet = new Set(exKeys);

  const missingInExample = envKeys.filter((k) => !exSet.has(k)); // in .env, undocumented
  const missingInEnv = exKeys.filter((k) => !envSet.has(k));     // documented, absent locally

  const emptyInEnv = [];
  const seenEmpty = new Set();
  for (const e of envEntries) {
    if (e.type === 'kv' && !ignore.has(e.key) && isEmpty(e.value) && !seenEmpty.has(e.key)) {
      seenEmpty.add(e.key);
      emptyInEnv.push(e.key);
    }
  }

  return {
    env: envKeys,
    example: exKeys,
    matched: envKeys.filter((k) => exSet.has(k)),
    missingInExample,
    missingInEnv,
    emptyInEnv,
  };
}

/**
 * Build the contents of a .env.example from a .env.
 *
 * Two behaviours:
 *  - No existing example (or opts.force): mirror the .env structure — keep its
 *    comments and blank lines, but blank every value. Good for first-time setup.
 *  - Existing example: non-destructively merge. Keep every line of the existing
 *    example (its curated comments and placeholder values), append keys present
 *    in .env but missing from the example, and — only with opts.prune — drop
 *    lines for keys that no longer exist in .env.
 *
 * @param {string} envContent
 * @param {string|null} exampleContent
 * @param {{force?: boolean, prune?: boolean, placeholder?: string}} [opts]
 * @returns {{content: string, added: string[], removed: string[]}}
 */
function generate(envContent, exampleContent, opts = {}) {
  const placeholder = opts.placeholder != null ? opts.placeholder : '';
  const envEntries = parse(envContent);
  const envKeys = keys(envEntries);
  const envKeySet = new Set(envKeys);

  const blank = (e) => `${e.exported ? 'export ' : ''}${e.key}=${placeholder}`;

  // Fresh generation: mirror the .env, blanking values.
  if (!exampleContent || opts.force) {
    const lines = envEntries.map((e) => (e.type === 'kv' ? blank(e) : e.raw));
    return { content: lines.join('\n') + '\n', added: envKeys.slice(), removed: [] };
  }

  // Merge into existing example.
  const exEntries = parse(exampleContent);
  const exKeySet = new Set(keys(exEntries));

  const kept = [];
  const removed = [];
  for (const e of exEntries) {
    if (e.type === 'kv' && opts.prune && !envKeySet.has(e.key)) { removed.push(e.key); continue; }
    kept.push(e.raw);
  }

  // Keys in .env the example does not document yet, in .env order.
  const added = envKeys.filter((k) => !exKeySet.has(k));
  const addedLines = [];
  if (added.length) {
    const byKey = new Map();
    for (const e of envEntries) if (e.type === 'kv' && !byKey.has(e.key)) byKey.set(e.key, e);
    if (kept.length && kept[kept.length - 1].trim() !== '') addedLines.push('');
    addedLines.push('# Added by envsync');
    for (const k of added) addedLines.push(blank(byKey.get(k)));
  }

  const content = [...kept, ...addedLines].join('\n').replace(/\n*$/, '') + '\n';
  return { content, added, removed };
}

module.exports = { parse, keys, isEmpty, compare, generate, KEY_RE };
