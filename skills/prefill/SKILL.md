---
name: prefill
description: Use the zero-knowledge headless Prefill CLI (`prefill` / `pnpm cli`) to read, write, search, and export across all 7 encrypted Prefill products: Tasks, Notes, Journal, Drive, Docs, Sheets, and Books. Use when the user asks to manage their Prefill tasks, notes, daily journal, Drive files, Docs, Sheets spreadsheets/formulas, or Books library/highlights.
---

# Prefill Headless CLI

Prefill is end-to-end encrypted on the device. Never call raw Prefill HTTP endpoints directly — always use the `prefill` CLI (or `pnpm cli` inside the Prefill repo), which handles Argon2id key derivation, `libsodium` XChaCha20-Poly1305 record/blob encryption, TipTap Markdown conversion, IronCalc formula evaluation, and EPUB/PDF parsing locally.

## First Step: Discover Commands & Check Auth

1. Run `prefill schema --json` (or `pnpm cli schema --json`) once to inspect the exact command and flag catalog if unsure of a flag name.
2. Check session status with `prefill auth status --json`.
   - If `not_logged_in` or `unauthorized`, ask the user to sign in (`prefill auth login --url <url> --email <email> --password-stdin`) or provide `PREFILL_SESSION` + `PREFILL_ACCOUNT_KEY` (or `PREFILL_EMAIL` + `PREFILL_PASSWORD`).
   - Never print or log passwords, recovery keys, `PREFILL_ACCOUNT_KEY`, or `PREFILL_SESSION` values.

## Agent Ergonomics

- Always pass `--json` (automatic when piped). Every command returns `{ "ok": true, ... }` or `{ "ok": false, "error": { "code", "message" } }`.
- For multi-line content (`--body`, `--append`, `--notes`, `--values`, `--quote`, `--note`), prefer stdin (`--body -`) or a file (`--body @path.md`) to avoid shell-escaping errors.
- Target a local dev instance with `--url http://127.0.0.1:19405` or `PREFILL_URL`.

## Product Quick Reference

| Product | Common Commands |
| --- | --- |
| **Tasks** | `tasks list [--view inbox\|today\|upcoming\|logbook]`, `tasks create "<text>" --quick`, `tasks update <id>`, `tasks complete <id>`, `tasks subtask add <taskId> "<title>"`, `tasks lists`, `tasks counts` |
| **Notes** | `notes list [--notebook <name>]`, `notes get <id>`, `notes create "<title>" --body -`, `notes update <id> --append -`, `notes search "<q>"`, `notes notebooks`, `notes attach <pageId> <path>` |
| **Journal** | `journal get today`, `journal write today --body - --mood bright`, `journal list [--from YYYY-MM-DD] [--mood <m>]`, `journal search "<q>"`, `journal journals`, `journal attach today <path>` |
| **Drive** | `drive list [--parent <id>] [--type file\|folder\|docs\|sheets]`, `drive mkdir "<name>"`, `drive upload <path>`, `drive download <id> <out\|->`, `drive move <id> <parentId\|root>`, `drive share create <id> --public` |
| **Docs** | `docs list`, `docs get <id> [--format markdown\|json\|text]`, `docs create "<name>" --body -`, `docs update <id> --append -`, `docs export <id> out.docx` |
| **Sheets** | `sheets list`, `sheets create "<name>" [--from-csv a.csv]`, `sheets info <id>`, `sheets read <id> [--sheet <name>] [--range A1:Z50]`, `sheets set <id> B4 "=SUM(B2:B3)"`, `sheets set-range <id> A1 --values -`, `sheets export <id> out.xlsx` |
| **Books** | `books list`, `books add <file.epub\|pdf>`, `books read <id> --toc`, `books read <id> --page 0`, `books progress <id> --page 2 --offset 0.5`, `books marks add <id> --page 0 --kind Highlight --quote "..." --note "..."`, `books export-notes <id> --format md` |

## Safety & Concurrency

- Prefer `trash` over permanent `delete`/`purge` unless the user explicitly asks to permanently delete data.
- For `sheets set-range`, batch multiple cell updates in a single JSON 2D array instead of calling `sheets set` in a loop.
- For `docs update`, read the current Markdown (`docs get <id> --format markdown`) before replacing `--body`, or use `--append` to preserve existing content.
