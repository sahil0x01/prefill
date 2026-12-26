import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_BASE_URL = "https://prefill.here";

export type StoredSession = {
  baseUrl: string;
  email: string;
  userId: string;
  sessionCookie: string;
  accountKey: string;
  savedAt: string;
};

export function sessionFilePath(): string {
  if (process.env.PREFILL_SESSION_FILE) return process.env.PREFILL_SESSION_FILE;
  const dir = process.env.PREFILL_CONFIG_DIR ?? join(homedir(), ".config", "prefill");
  return join(dir, "session.json");
}

export async function loadStoredSession(): Promise<StoredSession | null> {
  const envCookie = process.env.PREFILL_SESSION;
  const envKey = process.env.PREFILL_ACCOUNT_KEY;
  if (envCookie && envKey) {
    return {
      baseUrl: normalizeBaseUrl(process.env.PREFILL_URL ?? DEFAULT_BASE_URL),
      email: process.env.PREFILL_EMAIL ?? "",
      userId: "",
      sessionCookie: envCookie,
      accountKey: envKey,
      savedAt: new Date().toISOString(),
    };
  }
  const path = sessionFilePath();
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (!parsed.baseUrl || !parsed.sessionCookie || !parsed.accountKey) return null;
    return {
      baseUrl: normalizeBaseUrl(process.env.PREFILL_URL ?? parsed.baseUrl),
      email: parsed.email ?? "",
      userId: parsed.userId ?? "",
      sessionCookie: parsed.sessionCookie,
      accountKey: parsed.accountKey,
      savedAt: parsed.savedAt ?? "",
    };
  } catch {
    return null;
  }
}

export async function saveStoredSession(session: StoredSession): Promise<string> {
  const path = sessionFilePath();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const payload = JSON.stringify({ ...session, baseUrl: normalizeBaseUrl(session.baseUrl) }, null, 2) + "\n";
  await writeFile(path, payload, { encoding: "utf8", mode: 0o600 });
  try {
    await chmod(path, 0o600);
  } catch {
    // Best-effort on filesystems without POSIX modes
  }
  return path;
}

export async function clearStoredSession(): Promise<void> {
  const path = sessionFilePath();
  await rm(path, { force: true });
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}
