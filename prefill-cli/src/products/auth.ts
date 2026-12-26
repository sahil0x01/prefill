import { createInterface } from "node:readline/promises";
import { CliError, flag, hasFlag, parseCliArgs, readStdin } from "../args.ts";
import { PrefillClient } from "../client.ts";
import { clearStoredSession, DEFAULT_BASE_URL, loadStoredSession, sessionFilePath } from "../config.ts";

async function promptLine(label: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question(label)).trim();
  } finally {
    rl.close();
  }
}

async function resolveCredentials(parsed: ReturnType<typeof parseCliArgs>): Promise<{ url: string; email: string; password: string }> {
  const url = flag(parsed, "url") ?? process.env.PREFILL_URL ?? DEFAULT_BASE_URL;
  let email = flag(parsed, "email") ?? process.env.PREFILL_EMAIL ?? "";
  let password = flag(parsed, "password") ?? process.env.PREFILL_PASSWORD ?? "";

  if (hasFlag(parsed, "password-stdin")) {
    password = (await readStdin()).replace(/\r?\n$/, "");
  }
  if (!email && process.stdin.isTTY) {
    email = await promptLine("Email: ");
  }
  if (!password && process.stdin.isTTY) {
    password = await promptLine("Password: ");
  }
  if (!email || !password) {
    throw new CliError(
      "missing_credentials",
      "Provide --email and --password (or --password-stdin, or PREFILL_EMAIL + PREFILL_PASSWORD).",
    );
  }
  return { url, email, password };
}

export async function runAuth(argv: string[]): Promise<unknown> {
  const [sub = "status", ...rest] = argv;
  const parsed = parseCliArgs(rest, ["password-stdin", "no-save"]);

  switch (sub) {
    case "login": {
      const { url, email, password } = await resolveCredentials(parsed);
      const client = new PrefillClient(url);
      const persist = !hasFlag(parsed, "no-save");
      const { me, sessionPath } = await client.login(email, password, { persist });
      return {
        ok: true,
        action: "login",
        baseUrl: client.baseUrl,
        user: me.user,
        plan: me.plan,
        sessionPath: sessionPath ?? null,
      };
    }

    case "signup": {
      const { url, email, password } = await resolveCredentials(parsed);
      const client = new PrefillClient(url);
      const persist = !hasFlag(parsed, "no-save");
      const { me, recoveryKey, sessionPath } = await client.signup(email, password, { persist });
      return {
        ok: true,
        action: "signup",
        baseUrl: client.baseUrl,
        user: me.user,
        plan: me.plan,
        recoveryKey,
        sessionPath: sessionPath ?? null,
      };
    }

    case "status":
    case "whoami": {
      const stored = await loadStoredSession();
      const url = flag(parsed, "url") ?? stored?.baseUrl;
      const client = await PrefillClient.fromEnvironment(url);
      const me = await client.me();
      return {
        ok: true,
        baseUrl: client.baseUrl,
        sessionFile: sessionFilePath(),
        user: me?.user ?? null,
        plan: me?.plan ?? null,
      };
    }

    case "logout": {
      const stored = await loadStoredSession();
      if (stored) {
        try {
          const client = new PrefillClient(flag(parsed, "url") ?? stored.baseUrl, stored.sessionCookie);
          await client.logout();
        } catch {
          // Always clear local credentials even if server session is already gone
        }
      }
      await clearStoredSession();
      return { ok: true, action: "logout", sessionFile: sessionFilePath() };
    }

    case "sessions": {
      const client = await PrefillClient.fromEnvironment(flag(parsed, "url"));
      const sessions = await client.sessions();
      return { ok: true, sessions };
    }

    default:
      throw new CliError("unknown_command", `Unknown auth subcommand: ${sub}. Expected login, signup, status, whoami, logout, sessions.`);
  }
}
