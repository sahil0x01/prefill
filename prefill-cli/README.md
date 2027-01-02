# `prefill-cli` — Headless E2EE CLI for All 7 Prefill Products

`prefill` gives AI agents and scripts full, zero-knowledge, end-to-end encrypted access to every Prefill product from the command line:

- **Tasks** (`prefill tasks`) — tasks, lists, tags, subtasks, natural-language `--quick` parsing, recurring completion, attachments
- **Notes** (`prefill notes`) — Markdown notes, nested notebooks, search, backlinks, trash/restore/purge, attachments
- **Journal** (`prefill journal`) — daily entries (`YYYY-MM-DD` / `today`), journals, moods, search, photo attachments
- **Drive** (`prefill drive`) — encrypted file upload/download (inline + single/multipart blobs), folders, move, star, trash, sharing
- **Docs** (`prefill docs`) — rich documents via Markdown ↔ TipTap JSON, styles, word goals, `.md` and `.docx` export
- **Sheets** (`prefill sheets`) — spreadsheets powered by IronCalc WASM (live formula evaluation, cell/range read & write, tabs, `.csv` / `.xlsx` / `.json` export)
- **Books** (`prefill books`) — EPUB & PDF library, headless text/TOC extraction, reading progress, highlights/annotations, Markdown/JSON notebook export

## Quickstart

Install with Homebrew or npm (Node.js 24+ for npm).

```sh
brew install sahil0x01/tap/pf
# or
npm install -g https://github.com/sahil0x01/prefill/releases/download/cli-v0.1.0/prefill-cli-0.1.0.tgz
```

Both commands install `pf` and `prefill`. Check for a conflicting `pf` executable before installing. The npm package named `pf` is unrelated.

```bash
# 1. Sign in (or create an account on a local preview instance)
pf auth login --url https://prefill.here --email you@example.com --password-stdin

# 2. Discover every command & flag as JSON (ideal for AI agents)
pf schema --json

# 3. Use any of the 7 products
pf tasks create "Ship v1 tomorrow 9am #launch !3" --quick --json
pf notes create "Launch Checklist" --body "# Launch\n- [ ] Verify CLI" --json
pf journal write today --body "Shipped headless CLI for all 7 products." --mood bright --json
pf drive upload ./report.pdf --json
pf docs create "Architecture Brief" --body "# Overview\nEnd-to-end encrypted." --json
pf sheets create "Budget" --json
pf books list --json
```

## Authentication & Zero-Knowledge E2EE

All encryption and decryption happens locally on the device using the exact same `Vault` (`libsodium-wrappers-sumo` Argon2id + XChaCha20-Poly1305) as the Prefill web apps.

- `prefill auth login` saves the session cookie and unwrapped account key to `~/.config/prefill/session.json` (`0600`).
- Override the session path for isolated agent profiles via `PREFILL_CONFIG_DIR` or `PREFILL_SESSION_FILE`.
- For stateless / CI agents, pass environment variables directly:
  - `PREFILL_URL` (default `https://prefill.here`)
  - `PREFILL_SESSION` + `PREFILL_ACCOUNT_KEY` (or `PREFILL_EMAIL` + `PREFILL_PASSWORD`)

## Agent Conventions

- Pass `--json` (or pipe stdout) for compact, deterministic JSON responses with `{ "ok": true, ... }` or `{ "ok": false, "error": { "code", "message" } }`.
- Multi-line content flags (`--body`, `--append`, `--notes`, `--values`, `--quote`, `--note`) accept literal strings, `-` (read from `stdin`), or `@path/to/file`.
