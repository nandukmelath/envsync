#!/usr/bin/env node
'use strict';

/**
 * envsync CLI — keep your .env.example in sync with .env.
 *
 * Commands:
 *   envsync [check]   Compare .env against .env.example (default). Exits 1 on drift.
 *   envsync gen       Create or update .env.example from .env (values blanked).
 *
 * Run `envsync --help` for the full reference.
 */

const fs = require('fs');
const core = require('../src/index.js');
const pkg = require('../package.json');

// ---------------------------------------------------------------------------
// Tiny zero-dependency colour helper. Honours NO_COLOR, FORCE_COLOR, --no-color
// and falls back to plain text when stdout is not a TTY (e.g. in CI logs).
// ---------------------------------------------------------------------------
const useColor = (() => {
  if (process.argv.includes('--no-color')) return false;
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return true;
  return process.stdout.isTTY === true;
})();
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const red = paint('31');
const green = paint('32');
const yellow = paint('33');
const cyan = paint('36');
const dim = paint('2');
const bold = paint('1');

const plural = (n) => (n === 1 ? '' : 's');

// ---------------------------------------------------------------------------
// Argument parsing (no dependencies). Supports:
//   command positional, --flag, --flag=value, --flag value (for known value
//   flags), and the short aliases -h / -v.
// ---------------------------------------------------------------------------
const VALUE_FLAGS = new Set(['env', 'example', 'ignore', 'placeholder']);

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { out._.push(...argv.slice(i + 1)); break; }

    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        out.flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (VALUE_FLAGS.has(key) && next !== undefined && !next.startsWith('-')) {
          out.flags[key] = next;
          i++;
        } else {
          out.flags[key] = true;
        }
      }
    } else if (a.length > 1 && a[0] === '-') {
      for (const ch of a.slice(1)) {
        if (ch === 'h') out.flags.help = true;
        else if (ch === 'v') out.flags.version = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function readFileSafe(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function print(s) { process.stdout.write(s + '\n'); }

function fail(json, code, msg, obj) {
  if (json) print(JSON.stringify(Object.assign({ ok: false, error: msg }, obj), null, 2));
  else console.error(red(`✖ ${msg}`));
  process.exit(code);
}

const HELP = `${bold('envsync')} — keep your .env.example in sync with .env

${bold('USAGE')}
  envsync [check] [options]      Compare .env against .env.example (default)
  envsync gen      [options]     Create/update .env.example from .env
  envsync --help | --version

${bold('CHECK OPTIONS')}
  --env <path>             Path to the env file        (default: .env)
  --example <path>         Path to the example file    (default: .env.example)
  --ignore <a,b,c>         Comma-separated keys to ignore
  --check-values           Also fail on empty values in .env
  --allow-missing-in-env   Don't fail when .env.example has keys absent from .env
  --json                   Machine-readable output
  --quiet                  Suppress the header line
  --no-color               Disable ANSI colours

${bold('GEN OPTIONS')}
  --env <path>             Source env file             (default: .env)
  --example <path>         Target example file         (default: .env.example)
  --placeholder=<text>     Value to write for each key (default: empty)
  --prune                  Remove keys no longer present in .env
  --force                  Rebuild example from .env, discarding existing layout
  --dry-run                Report what would change; write nothing (exit 1 if stale)
  --json                   Machine-readable output

${bold('EXIT CODES')}
  0  in sync / up to date      1  drift detected      2  usage or IO error

${bold('EXAMPLES')}
  npx envsync                       # check using defaults
  envsync gen                       # create or update .env.example
  envsync --check-values --json     # strict check, JSON for CI
  envsync gen --dry-run             # fail CI if .env.example is stale

  ${dim('Docs:')} https://github.com/nandukmelath/envsync`;

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
function runCheck({ envPath, examplePath, ignore, flags }) {
  const json = !!flags.json;
  const quiet = !!flags.quiet;

  const envContent = readFileSafe(envPath);
  if (envContent === null) {
    fail(json, 2, `Env file not found: ${envPath}`, { env: envPath });
  }

  const exampleContent = readFileSafe(examplePath);
  if (exampleContent === null) {
    if (json) {
      print(JSON.stringify({ inSync: false, error: `Example file not found: ${examplePath}`, env: envPath, example: examplePath }, null, 2));
    } else {
      console.error(red(`✖ ${examplePath} not found.`));
      console.error(dim('  Run ') + cyan('envsync gen') + dim(` to create it from ${envPath}.`));
    }
    process.exit(1);
  }

  const result = core.compare(envContent, exampleContent, { ignore });

  const checkValues = !!flags['check-values'];
  const allowMissingInEnv = !!flags['allow-missing-in-env'];

  const failMissingExample = result.missingInExample.length > 0;
  const failMissingEnv = result.missingInEnv.length > 0 && !allowMissingInEnv;
  const failEmpty = checkValues && result.emptyInEnv.length > 0;
  const drift = failMissingExample || failMissingEnv || failEmpty;

  if (json) {
    const payload = {
      inSync: !drift,
      env: envPath,
      example: examplePath,
      matched: result.matched.length,
      missingInExample: result.missingInExample,
      missingInEnv: result.missingInEnv,
    };
    if (checkValues) payload.emptyInEnv = result.emptyInEnv;
    print(JSON.stringify(payload, null, 2));
    process.exit(drift ? 1 : 0);
  }

  if (!quiet) {
    print(`${bold('envsync')} ${dim('— checking')} ${cyan(envPath)} ${dim('against')} ${cyan(examplePath)}\n`);
  }

  if (!drift) {
    print(green('✔ In sync') + dim(` — ${result.matched.length} key${plural(result.matched.length)} match.`));
    process.exit(0);
  }

  if (failMissingExample) {
    const n = result.missingInExample.length;
    print(red(`✖ ${n} key${plural(n)} in ${envPath} missing from ${examplePath}:`));
    for (const k of result.missingInExample) print(`    ${green('+')} ${k}`);
    print('');
  }

  if (result.missingInEnv.length > 0) {
    const n = result.missingInEnv.length;
    const tint = allowMissingInEnv ? yellow : red;
    const mark = allowMissingInEnv ? '!' : '✖';
    print(tint(`${mark} ${n} key${plural(n)} in ${examplePath} missing from ${envPath}:`));
    for (const k of result.missingInEnv) print(`    ${red('-')} ${k}`);
    print('');
  }

  if (failEmpty) {
    const n = result.emptyInEnv.length;
    print(yellow(`! ${n} key${plural(n)} in ${envPath} ${n === 1 ? 'has an empty value' : 'have empty values'}:`));
    for (const k of result.emptyInEnv) print(`    ${yellow('?')} ${k}`);
    print('');
  }

  if (failMissingExample) {
    print(dim('Run ') + cyan('envsync gen') + dim(` to update ${examplePath}.`));
  }

  const total =
    result.missingInExample.length +
    (failMissingEnv ? result.missingInEnv.length : 0) +
    (failEmpty ? result.emptyInEnv.length : 0);
  print('\n' + red('✖ Drift detected') + dim(` (${total} issue${plural(total)}).`));
  process.exit(1);
}

function runGenerate({ envPath, examplePath, flags }) {
  const json = !!flags.json;

  const envContent = readFileSafe(envPath);
  if (envContent === null) {
    fail(json, 2, `Env file not found: ${envPath}`, { env: envPath });
  }

  const existing = readFileSafe(examplePath);
  const placeholder =
    flags.placeholder != null && flags.placeholder !== true ? String(flags.placeholder) : '';

  const { content, added, removed } = core.generate(envContent, existing, {
    force: !!flags.force,
    prune: !!flags.prune,
    placeholder,
  });

  const dry = !!flags['dry-run'] || !!flags['dry'];
  const changed = existing == null || content !== existing;

  if (json) {
    print(JSON.stringify({ example: examplePath, changed, added, removed, wrote: changed && !dry }, null, 2));
    process.exit(dry && changed ? 1 : 0);
  }

  if (!changed) {
    print(green(`✔ ${examplePath} already up to date.`));
    process.exit(0);
  }

  if (dry) {
    print(yellow(`${examplePath} is out of date:`));
    for (const k of added) print(`    ${green('+')} ${k}`);
    for (const k of removed) print(`    ${red('-')} ${k}`);
    print(dim('\nRun ') + cyan('envsync gen') + dim(' to apply.'));
    process.exit(1);
  }

  fs.writeFileSync(examplePath, content);

  const parts = [];
  if (added.length) parts.push(green(`+${added.length}`));
  if (removed.length) parts.push(red(`-${removed.length}`));
  const summary = parts.length ? dim(' (') + parts.join(dim(', ')) + dim(')') : '';
  print(green(`✔ Wrote ${examplePath}`) + summary + (existing == null ? dim(' — created') : ''));
  for (const k of added) print(`    ${green('+')} ${k}`);
  for (const k of removed) print(`    ${red('-')} ${k}`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.flags.version) { print(pkg.version); return; }

  let cmd = args._[0] || 'check';
  if (args.flags.help || cmd === 'help') { print(HELP); return; }

  const envPath = typeof args.flags.env === 'string' ? args.flags.env : '.env';
  const examplePath = typeof args.flags.example === 'string' ? args.flags.example : '.env.example';
  const ignore = typeof args.flags.ignore === 'string'
    ? args.flags.ignore.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  if (cmd === 'check') return runCheck({ envPath, examplePath, ignore, flags: args.flags });
  if (cmd === 'gen' || cmd === 'generate') return runGenerate({ envPath, examplePath, flags: args.flags });

  console.error(red(`✖ Unknown command: ${cmd}`));
  console.error(dim('  Run ') + cyan('envsync --help') + dim(' for usage.'));
  process.exit(2);
}

try {
  main();
} catch (e) {
  console.error(red(`✖ ${e && e.message ? e.message : e}`));
  process.exit(2);
}
