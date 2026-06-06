# envsync

> Keep your `.env.example` in sync with `.env` — before a missing variable breaks someone's build.

[![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
[![node](https://img.shields.io/badge/node-%3E%3D14-brightgreen.svg)](package.json)
[![tests](https://img.shields.io/badge/tests-29%20passing-brightgreen.svg)](test)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Every team has hit this: you add `STRIPE_SECRET_KEY` to your local `.env`, ship the feature, and forget to add it to `.env.example`. A teammate pulls, runs the app, and gets a cryptic crash three layers deep. Or the reverse — `.env.example` lists a variable nobody uses anymore.

**envsync** is a tiny, zero-dependency CLI that keeps the two files honest. It works with any language or framework — anything that uses a `.env` file. Run it locally, in a pre-commit hook, or as a CI gate.

```console
$ npx envsync
envsync — checking .env against .env.example

✖ 1 key in .env missing from .env.example:
    + STRIPE_SECRET_KEY

Run envsync gen to update .env.example.

✖ Drift detected (1 issue).
```

```console
$ npx envsync gen
✔ Wrote .env.example (+1)
    + STRIPE_SECRET_KEY
```

---

## Why envsync

- **Zero dependencies.** One small package, nothing transitive. Fast to install, nothing to audit.
- **Language-agnostic.** Node, Python, Ruby, Go, Rust, PHP — if it reads a `.env`, this works.
- **CI-friendly.** Clear exit codes and a `--json` mode. Drop it into any pipeline.
- **Never leaks secrets.** `gen` copies *keys*, never values. Your `.env.example` stays safe to commit.
- **Non-destructive.** `gen` preserves the comments and placeholder values you already curated.

## Install

Run it directly from GitHub — no install, always the latest:

```bash
npx github:nandukmelath/envsync
```

> **npm release coming soon.** Once published, the shorter forms below will work;
> until then use the `github:` form above.

```bash
npx envsync                      # run once
npm install --save-dev envsync   # add to a project
npm install --global envsync     # install globally
```

## Usage

### Check (default)

Compare `.env` against `.env.example` and exit non-zero if their key sets differ:

```bash
envsync            # same as: envsync check
```

### Generate / update the example

Create `.env.example` from `.env`, or add any keys it's missing — values blanked out:

```bash
envsync gen
```

`gen` is **non-destructive**: it keeps every comment and placeholder already in your `.env.example` and only appends what's missing. Use `--prune` to also remove keys that no longer exist in `.env`, or `--force` to rebuild from scratch.

## Commands & options

```
envsync [check] [options]      Compare .env against .env.example (default)
envsync gen      [options]     Create/update .env.example from .env
envsync --help | --version
```

### Check options

| Option | Description |
| --- | --- |
| `--env <path>` | Path to the env file (default `.env`) |
| `--example <path>` | Path to the example file (default `.env.example`) |
| `--ignore <a,b,c>` | Comma-separated keys to exclude from the comparison |
| `--check-values` | Also fail when a key in `.env` has an empty value |
| `--allow-missing-in-env` | Don't fail when `.env.example` has keys absent from `.env` (e.g. optional vars) |
| `--json` | Machine-readable output |
| `--quiet` | Suppress the header line |
| `--no-color` | Disable ANSI colours |

### Gen options

| Option | Description |
| --- | --- |
| `--env <path>` | Source env file (default `.env`) |
| `--example <path>` | Target example file (default `.env.example`) |
| `--placeholder=<text>` | Value to write for each key (default: empty) |
| `--prune` | Remove keys no longer present in `.env` |
| `--force` | Rebuild the example from `.env`, discarding the existing layout |
| `--dry-run` | Report what would change; write nothing (exit 1 if stale) |
| `--json` | Machine-readable output |

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | In sync / up to date |
| `1` | Drift detected |
| `2` | Usage or IO error (e.g. `.env` not found) |

## Automate it

The check is most valuable where a real `.env` exists — so the best place to run it is a **pre-commit hook**, with CI as a backstop.

### Pre-commit hook (no dependencies)

Catch drift before it's ever committed — the `.env` on your machine is the source of truth:

```bash
# .git/hooks/pre-commit  (remember: chmod +x)
#!/bin/sh
npx envsync || {
  echo "envsync: .env and .env.example are out of sync. Run 'npx envsync gen'."
  exit 1
}
```

With [Husky](https://typicode.github.io/husky/):

```bash
npx husky add .husky/pre-commit "npx envsync"
```

### GitHub Actions

CI usually has no committed `.env` (it's secret). The honest, useful pattern is to verify the `.env` your pipeline *already builds from secrets* is fully documented in the committed `.env.example`:

```yaml
# .github/workflows/env-check.yml
name: env-check
on: [push, pull_request]
jobs:
  envsync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      # Your CI probably already does something like this to run the app/tests.
      # `--allow-missing-in-env` ignores optional keys that this job doesn't set.
      - run: |
          printf 'DATABASE_URL=%s\n' "${{ secrets.DATABASE_URL }}" >> .env
          printf 'STRIPE_SECRET_KEY=%s\n' "${{ secrets.STRIPE_SECRET_KEY }}" >> .env
      - run: npx envsync --allow-missing-in-env
```

This fails the build the moment a developer adds a variable to the running config but forgets to document it in `.env.example`.

## Programmatic API

The core is exported and pure — no filesystem, no `process.exit`:

```js
const { compare, generate, parse } = require('envsync');

const result = compare(envText, exampleText);
// → { missingInExample, missingInEnv, emptyInEnv, matched, env, example }

const { content, added, removed } = generate(envText, exampleText, { prune: true });
```

## What it understands

A line is treated as a variable when it looks like `KEY=value`, with these niceties:

- `export KEY=value` (shell-style env files) — the `export` prefix is recognised.
- Quoted values: `KEY="value"` and `KEY='value'`.
- Values that contain `=`, like `DATABASE_URL=postgres://u:p@h/db?ssl=true`.
- `# comments` and blank lines are preserved when generating.
- Empty values (`KEY=`, `KEY=""`) are detected by `--check-values`.

Keys must match `^[A-Za-z_][A-Za-z0-9_]*$`. Anything else is left untouched.

> **A note on secrets:** `gen` only ever copies key names and the comments you wrote — never values. If you keep secret material *inside comments* in your `.env`, those comments would be copied; keep comments descriptive, not sensitive.

## FAQ

**How is this different from `dotenv`?**
`dotenv` *loads* variables at runtime. envsync *audits* the files at dev/CI time. They're complementary.

**Does it run my code or read my secrets?**
No. It parses text files locally and prints a report. Values are never transmitted anywhere, and `gen` never writes them out.

**Multiple env files (`.env`, `.env.local`)?**
Point `--env` / `--example` at the pair you want. Run it once per pair (e.g. in an npm script). First-class multi-file support is on the roadmap.

## Roadmap

- [ ] Multiple env/example pairs in one invocation
- [ ] Config block in `package.json`
- [ ] Optional value-format rules (URL, number, non-empty) for `--check-values`
- [ ] Published npm release + provenance

## Contributing

Issues and PRs welcome. The whole tool is two small files (`src/index.js`, `bin/envsync.js`) with a full test suite:

```bash
git clone https://github.com/nandukmelath/envsync
cd envsync
npm test
```

## License

[MIT](LICENSE) © Nandu Kannan Melath
