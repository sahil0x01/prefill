# AGENTS.md — Prefill Monorepo

Prefill is an open-source, zero-knowledge encrypted suite of 7 products (**Tasks, Notes, Journal, Drive, Docs, Sheets, Books**) under one account.

## Headless CLI (`@prefill/cli`)

All 7 products are usable headlessly by AI agents through `prefill-cli/` (client-side E2EE using `libsodium-wrappers-sumo` — the server never sees plaintext).

- **Discover all commands as JSON**: `pnpm cli schema --json`
- **Run any command**: `pnpm cli <product> <command> [args] --json`
- **Products**: `auth`, `tasks`, `notes`, `journal`, `drive`, `docs`, `sheets`, `books`
- **Docs**: `prefill-cli/README.md` and `skills/prefill/SKILL.md`

### Auth & Environment
- Local session file: `~/.config/prefill/session.json` (`0600`), overridable via `PREFILL_CONFIG_DIR` or `PREFILL_SESSION_FILE`.
- Stateless env vars: `PREFILL_URL` (default `https://prefill.here`), plus `PREFILL_SESSION` + `PREFILL_ACCOUNT_KEY` (or `PREFILL_EMAIL` + `PREFILL_PASSWORD`).
- Against a local preview server (`pnpm dev`), pass `--url http://127.0.0.1:19405`.

### Input & Output Conventions
- Pass `--json` (also automatic when stdout is not a TTY) for `{ "ok": true, ... }` or `{ "ok": false, "error": { "code", "message" } }`.
- Flags accepting long text (`--body`, `--append`, `--notes`, `--values`, `--quote`, `--note`) support literal text, `-` (stdin), or `@path/to/file`.

## Testing
- CLI unit tests: `node --test prefill-cli/src/test/unit.test.ts`
- CLI 7-product E2E test: `node --test prefill-cli/src/test/e2e.test.ts`
- CLI typecheck: `./prefill-cli/node_modules/.bin/tsc -p prefill-cli/tsconfig.json`
- Web & API tests: `pnpm test`, `pnpm test:api`
