import { CliError, flag, hasFlag, parseCliArgs } from "./args.ts";
import { PrefillClient } from "./client.ts";
import { runAuth } from "./products/auth.ts";
import { runBooks } from "./products/books.ts";
import { runDocs } from "./products/docs.ts";
import { runDrive } from "./products/drive.ts";
import { runJournal } from "./products/journal.ts";
import { runNotes } from "./products/notes.ts";
import { runSheets } from "./products/sheets.ts";
import { runTasks } from "./products/tasks.ts";
import { CLI_SCHEMA, CLI_VERSION } from "./schema.ts";

function formatHelp(product?: string): string {
  if (product && product in CLI_SCHEMA.products) {
    const entry = CLI_SCHEMA.products[product as keyof typeof CLI_SCHEMA.products];
    const lines = [`prefill ${product} — headless commands`, ""];
    for (const [cmd, usage] of Object.entries(entry.commands)) {
      lines.push(`  ${cmd.padEnd(14)} ${usage}`);
    }
    lines.push("", "Global flags: --json, --pretty, --url <baseUrl>, --help");
    return lines.join("\n");
  }
  return [
    `prefill v${CLI_VERSION} — Headless E2EE CLI for all 7 Prefill products`,
    "",
    "Usage:",
    "  prefill <product> <command> [args] [--json] [--pretty] [--url <baseUrl>]",
    "",
    "Products:",
    "  auth       Sign in, sign up, manage local E2EE session",
    "  tasks      Tasks, lists, tags, subtasks, natural-language quick add, attachments",
    "  notes      Markdown notes, notebooks/folders, search, backlinks, attachments",
    "  journal    Daily journal entries, journals, moods, search, photo attachments",
    "  drive      Encrypted files, folders, upload/download, move, trash, sharing",
    "  docs       Rich documents via Markdown <-> TipTap JSON, DOCX/MD export",
    "  sheets     Spreadsheets with IronCalc formula evaluation, ranges, CSV/XLSX export",
    "  books      EPUB/PDF library, headless text/TOC reading, progress, highlights & notes",
    "  schema     Emit machine-readable JSON command manifest for AI agents",
    "",
    "Run `prefill <product> --help` for product commands, or `prefill schema --json`.",
  ].join("\n");
}

function stripGlobalFlags(argv: string[]): { clean: string[]; json: boolean; pretty: boolean; help: boolean; version: boolean; url?: string } {
  const clean: string[] = [];
  let json = false;
  let pretty = false;
  let help = false;
  let version = false;
  let url: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--pretty") {
      pretty = true;
      json = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      version = true;
      continue;
    }
    if (arg === "--url" && argv[i + 1] !== undefined) {
      url = argv[i + 1];
      i++;
      continue;
    }
    if (arg.startsWith("--url=")) {
      url = arg.slice(6);
      continue;
    }
    clean.push(arg);
  }
  return { clean, json, pretty, help, version, url };
}

function printResult(result: unknown, opts: { json: boolean; pretty: boolean }): void {
  if (result && typeof result === "object" && "__rawStdoutWritten" in result) return;
  const asJson = opts.json || !process.stdout.isTTY;
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, opts.pretty ? 2 : 0) + "\n");
  } else {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  }
}

export async function main(argv: string[]): Promise<number> {
  const globals = stripGlobalFlags(argv);
  const [product, ...rest] = globals.clean;
  const emitJson = globals.json || !process.stdout.isTTY;

  try {
    if (globals.version && !product) {
      printResult({ ok: true, name: "prefill", version: CLI_VERSION }, globals);
      return 0;
    }
    if (!product || (globals.help && !product)) {
      process.stdout.write(formatHelp() + "\n");
      return 0;
    }
    if (globals.help) {
      process.stdout.write(formatHelp(product) + "\n");
      return 0;
    }
    if (product === "schema") {
      printResult(CLI_SCHEMA, { json: true, pretty: globals.pretty || process.stdout.isTTY });
      return 0;
    }
    if (product === "auth") {
      const authArgv = globals.url ? [...rest, "--url", globals.url] : rest;
      const out = await runAuth(authArgv);
      printResult(out, globals);
      return 0;
    }

    const parsedUrl = globals.url ?? flag(parseCliArgs(rest), "url");
    const client = await PrefillClient.fromEnvironment(parsedUrl);

    let out: unknown;
    switch (product) {
      case "tasks":
        out = await runTasks(client, rest);
        break;
      case "notes":
        out = await runNotes(client, rest);
        break;
      case "journal":
        out = await runJournal(client, rest);
        break;
      case "drive":
        out = await runDrive(client, rest);
        break;
      case "docs":
        out = await runDocs(client, rest);
        break;
      case "sheets":
        out = await runSheets(client, rest);
        break;
      case "books":
        out = await runBooks(client, rest);
        break;
      default:
        throw new CliError(
          "unknown_product",
          `Unknown product "${product}". Expected one of: auth, tasks, notes, journal, drive, docs, sheets, books, schema.`,
        );
    }

    printResult(out, globals);
    return 0;
  } catch (err) {
    const cliErr =
      err instanceof CliError
        ? err
        : new CliError("internal_error", err instanceof Error ? err.message : String(err));

    const payload = {
      ok: false,
      error: {
        code: cliErr.code,
        message: cliErr.message,
        ...(cliErr.status !== undefined ? { status: cliErr.status } : {}),
      },
    };
    if (emitJson || hasFlag(parseCliArgs(argv), "json")) {
      process.stdout.write(JSON.stringify(payload, null, globals.pretty ? 2 : 0) + "\n");
    } else {
      process.stderr.write(`Error [${cliErr.code}]: ${cliErr.message}\n`);
    }
    return cliErr.exitCode;
  }
}
