import { readFile } from "node:fs/promises";

export class CliError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly exitCode: number;

  constructor(code: string, message: string, opts?: { status?: number; exitCode?: number }) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.status = opts?.status;
    this.exitCode = opts?.exitCode ?? 1;
  }
}

export type ParsedArgs = {
  positionals: string[];
  flags: Map<string, string[]>;
  booleans: Set<string>;
};

const GLOBAL_BOOLEANS = new Set(["json", "pretty", "help", "h", "version", "v"]);

/**
 * Predictable, zero-dependency CLI argument parser built for both humans and AI agents.
 * - Supports `--key value`, `--key=value`, repeated flags, `--bool`, `-h`, and `--` stop marker.
 * - Flags listed in `booleanFlags` never consume the following token.
 */
export function parseCliArgs(argv: string[], booleanFlags: Iterable<string> = []): ParsedArgs {
  const boolSet = new Set<string>([...GLOBAL_BOOLEANS, ...booleanFlags]);
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();
  const booleans = new Set<string>();

  let afterDoubleDash = false;
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (afterDoubleDash) {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq !== -1) {
        const key = body.slice(0, eq);
        const val = body.slice(eq + 1);
        if (boolSet.has(key)) {
          if (val === "true" || val === "1" || val === "yes") booleans.add(key);
          else if (val === "false" || val === "0" || val === "no") booleans.delete(key);
          else flags.set(key, [...(flags.get(key) ?? []), val]);
        } else {
          flags.set(key, [...(flags.get(key) ?? []), val]);
        }
        continue;
      }
      if (boolSet.has(body)) {
        booleans.add(body);
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined) {
        booleans.add(body);
      } else {
        flags.set(body, [...(flags.get(body) ?? []), next]);
        i++;
      }
      continue;
    }
    if (token === "-h") {
      booleans.add("help");
      continue;
    }
    if (token === "-v") {
      booleans.add("version");
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags, booleans };
}

export function flag(parsed: ParsedArgs, name: string): string | undefined {
  const list = parsed.flags.get(name);
  return list && list.length > 0 ? list[list.length - 1] : undefined;
}

export function flagAll(parsed: ParsedArgs, name: string): string[] {
  return parsed.flags.get(name) ?? [];
}

export function hasFlag(parsed: ParsedArgs, name: string): boolean {
  return parsed.booleans.has(name) || (parsed.flags.get(name)?.length ?? 0) > 0;
}

export function boolFlag(parsed: ParsedArgs, name: string): boolean | undefined {
  const raw = flag(parsed, name);
  if (raw !== undefined) {
    if (raw === "true" || raw === "1" || raw === "yes") return true;
    if (raw === "false" || raw === "0" || raw === "no") return false;
    throw new CliError("invalid_argument", `Flag --${name} expects true or false, got ${JSON.stringify(raw)}`);
  }
  if (parsed.booleans.has(name)) return true;
  return undefined;
}

export function numFlag(parsed: ParsedArgs, name: string): number | undefined {
  const raw = flag(parsed, name);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new CliError("invalid_argument", `Flag --${name} expects a number, got ${JSON.stringify(raw)}`);
  }
  return n;
}

export function requirePositional(parsed: ParsedArgs, index: number, label: string): string {
  const val = parsed.positionals[index];
  if (!val) {
    throw new CliError("missing_argument", `Missing required argument: <${label}>`);
  }
  return val;
}

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Resolves a text flag that accepts literal text, `-` (stdin), or `@path` (file contents).
 */
export async function readTextInput(value: string | undefined): Promise<string | undefined> {
  if (value === undefined) return undefined;
  if (value === "-") return readStdin();
  if (value.startsWith("@") && value.length > 1) {
    return readFile(value.slice(1), "utf8");
  }
  return value;
}
