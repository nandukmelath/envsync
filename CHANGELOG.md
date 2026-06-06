# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/), and this project adheres to
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-06-06

### Added
- `envsync check` (default command) — compares `.env` against `.env.example`,
  reporting keys missing from either side and exiting non-zero on drift.
- `envsync gen` — creates or non-destructively updates `.env.example` from
  `.env`, blanking all values so no secrets are written.
- Flags: `--env`, `--example`, `--ignore`, `--check-values`,
  `--allow-missing-in-env`, `--placeholder`, `--prune`, `--force`, `--dry-run`,
  `--json`, `--quiet`, `--no-color`.
- Zero-dependency programmatic API: `parse`, `compare`, `generate`, `keys`,
  `isEmpty`.
- Support for `export KEY=value`, quoted values, and values containing `=`.
- Full unit + CLI test suite, run via `npm test` (`node --test`).

[1.0.0]: https://github.com/nandukmelath/envsync/releases/tag/v1.0.0
