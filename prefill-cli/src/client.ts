import { Vault, type Kdf, type KeyBundle } from "../../prefill-notes/apps/notes-web/src/crypto/vault.ts";
import { CliError } from "./args.ts";
import { DEFAULT_BASE_URL, loadStoredSession, normalizeBaseUrl, saveStoredSession, type StoredSession } from "./config.ts";

export type Source = "drive" | "notes" | "journal" | "tasks";

export type Me = {
  user: { id: string; email: string; email_verified: boolean; recovery_key_set: boolean };
  plan: { id: string; name: string; storage_limit_bytes: number; storage_used_bytes: number };
  kdf: Kdf;
  keys: { wrapped_account_key: string; public_key: string; wrapped_private_key: string };
};

export type RemoteRecord = {
  id: string;
  version: number;
  seq: number;
  deleted: boolean;
  ciphertext: string;
};

export type DecryptedRecord<T = Record<string, unknown>> = {
  id: string;
  version: number;
  seq: number;
  data: T;
};

export type Written = {
  version: number;
  seq: number;
  storage_used_bytes: number;
};

export type DeviceSession = {
  id: string;
  device: string;
  created_at: string;
  last_seen_at: string;
  current: boolean;
};

export type ReminderRow = {
  record_id: string;
  fire_at: string;
  snoozed_from?: string | null;
};

export type OwnerShare = {
  id: string;
  item_id: string;
  token: string;
  public: boolean;
  owner_key: string;
  revision: number;
  updated_at: number;
  expires_at: number | null;
  grants: { user_id: string; email: string; created_at: number }[];
};

const MULTIPART_PART_BYTES = 8 * 1024 * 1024;
export const MAX_INLINE_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_EXTERNAL_FILE_BYTES = 100 * 1024 * 1024;

function extractSessionCookie(headers: Headers): string | null {
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const cookies = typeof getSetCookie === "function" ? getSetCookie.call(headers) : [headers.get("set-cookie") ?? ""];
  for (const line of cookies) {
    const match = line.match(/(?:^|,\s*)prefill_session=([^;]+)/);
    if (match && match[1]) return match[1];
  }
  return null;
}

export class PrefillClient {
  readonly baseUrl: string;
  readonly vault: Vault;
  #sessionCookie: string;
  #me: Me | null = null;

  constructor(baseUrl: string, sessionCookie = "", vault = new Vault()) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.#sessionCookie = sessionCookie;
    this.vault = vault;
  }

  get sessionCookie(): string {
    return this.#sessionCookie;
  }

  /**
   * Authenticates using either stored session, env vars (PREFILL_SESSION + PREFILL_ACCOUNT_KEY),
   * or env email/password (PREFILL_EMAIL + PREFILL_PASSWORD).
   */
  static async fromEnvironment(urlOverride?: string): Promise<PrefillClient> {
    const stored = await loadStoredSession();
    if (stored) {
      const client = new PrefillClient(urlOverride ?? stored.baseUrl, stored.sessionCookie);
      const me = await client.me();
      if (!me) {
        throw new CliError("unauthorized", "Stored session has expired. Run `prefill auth login` again.", { status: 401 });
      }
      const ok = await client.vault.adoptAccountKey(stored.accountKey, me.keys.wrapped_private_key);
      if (!ok) {
        throw new CliError("vault_unlock_failed", "Stored account key does not match this account. Run `prefill auth login` again.");
      }
      client.#me = me;
      return client;
    }

    const envEmail = process.env.PREFILL_EMAIL;
    const envPassword = process.env.PREFILL_PASSWORD;
    if (envEmail && envPassword) {
      const client = new PrefillClient(urlOverride ?? process.env.PREFILL_URL ?? DEFAULT_BASE_URL);
      await client.login(envEmail, envPassword, { persist: false });
      return client;
    }

    throw new CliError(
      "not_logged_in",
      "Not signed in. Run `prefill auth login` or set PREFILL_SESSION + PREFILL_ACCOUNT_KEY (or PREFILL_EMAIL + PREFILL_PASSWORD).",
      { status: 401 },
    );
  }

  async request<T>(
    source: Source,
    path: string,
    opts?: { method?: string; body?: unknown; allowStatus?: number[] },
  ): Promise<{ data: T; headers: Headers; status: number }> {
    const cleanPath = path.replace(/^\/+/, "");
    const url = `${this.baseUrl}/${source}/api/${cleanPath}`;
    const method = opts?.method ?? (opts?.body === undefined ? "GET" : "POST");
    const headers: Record<string, string> = {
      "x-prefill-app": source,
      accept: "application/json",
    };
    if (this.#sessionCookie) {
      headers.cookie = `prefill_session=${this.#sessionCookie}`;
    }
    if (opts?.body !== undefined) {
      headers["content-type"] = "application/json";
    }

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers,
        body: opts?.body === undefined ? undefined : JSON.stringify(opts.body),
      });
    } catch (err) {
      throw new CliError("network", `Failed to connect to ${url}: ${err instanceof Error ? err.message : String(err)}`, { status: 0 });
    }

    const updatedCookie = extractSessionCookie(res.headers);
    if (updatedCookie) this.#sessionCookie = updatedCookie;

    const text = await res.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }

    if (!res.ok && !opts?.allowStatus?.includes(res.status)) {
      const errCode = (parsed as { error?: string })?.error ?? `http_${res.status}`;
      throw new CliError(errCode, `API error (${res.status} ${errCode}) on ${method} /${source}/api/${cleanPath}`, {
        status: res.status,
      });
    }

    return { data: parsed as T, headers: res.headers, status: res.status };
  }

  // ── Accounts & Auth ───────────────────────────────────────────────────

  async me(): Promise<Me | null> {
    if (this.#me) return this.#me;
    const { data, status } = await this.request<Me>("drive", "account/me", { allowStatus: [401] });
    if (status === 401) return null;
    this.#me = data;
    return data;
  }

  async login(email: string, password: string, opts?: { persist?: boolean }): Promise<{ me: Me; sessionPath?: string }> {
    const { data: kdf } = await this.request<Kdf>("drive", "auth/prelogin", { body: { email } });
    const authKey = await this.vault.deriveLogin(password, kdf);
    const { data: me } = await this.request<Me>("drive", "auth/login", { body: { email, auth_key: authKey } });
    if (!this.#sessionCookie) {
      throw new CliError("missing_session_cookie", "Login succeeded but server did not return a prefill_session cookie.");
    }
    const unlocked = await this.vault.unlock(me.keys.wrapped_account_key);
    if (!unlocked) {
      throw new CliError("vault_unlock_failed", "Failed to unwrap account key with provided password.");
    }
    this.#me = me;
    let sessionPath: string | undefined;
    if (opts?.persist !== false) {
      const accountKey = await this.vault.handOver();
      if (!accountKey) throw new CliError("vault_locked", "Vault unexpectedly locked after unlock.");
      const session: StoredSession = {
        baseUrl: this.baseUrl,
        email: me.user.email,
        userId: me.user.id,
        sessionCookie: this.#sessionCookie,
        accountKey,
        savedAt: new Date().toISOString(),
      };
      sessionPath = await saveStoredSession(session);
    }
    return { me, sessionPath };
  }

  async signup(
    email: string,
    password: string,
    opts?: { persist?: boolean },
  ): Promise<{ me: Me; recoveryKey: string; sessionPath?: string }> {
    const acct = await this.vault.createAccount(password);
    const { data: me } = await this.request<Me>("drive", "auth/signup", {
      body: { email, auth_key: acct.authKey, kdf: acct.kdf, keys: acct.keys as KeyBundle },
    });
    if (!this.#sessionCookie) {
      throw new CliError("missing_session_cookie", "Signup succeeded but server did not return a prefill_session cookie.");
    }
    this.#me = me;
    let sessionPath: string | undefined;
    if (opts?.persist !== false) {
      const accountKey = await this.vault.handOver();
      if (!accountKey) throw new CliError("vault_locked", "Vault unexpectedly locked after signup.");
      sessionPath = await saveStoredSession({
        baseUrl: this.baseUrl,
        email: me.user.email,
        userId: me.user.id,
        sessionCookie: this.#sessionCookie,
        accountKey,
        savedAt: new Date().toISOString(),
      });
    }
    return { me, recoveryKey: acct.recoveryKey, sessionPath };
  }

  async logout(): Promise<void> {
    if (this.#sessionCookie) {
      await this.request("drive", "auth/logout", { body: {}, allowStatus: [401] });
    }
    this.#sessionCookie = "";
    this.#me = null;
    this.vault.lock();
  }

  async sessions(): Promise<DeviceSession[]> {
    const { data } = await this.request<DeviceSession[]>("drive", "account/sessions");
    return data;
  }

  // ── Encrypted Records ─────────────────────────────────────────────────

  async listRecords<T = Record<string, unknown>>(source: Source): Promise<DecryptedRecord<T>[]> {
    const out: DecryptedRecord<T>[] = [];
    let since = 0;
    for (;;) {
      const { data: page } = await this.request<{ records: RemoteRecord[]; next: number; more: boolean }>(
        source,
        `records?since=${since}&limit=200`,
      );
      const live = page.records.filter((r) => !r.deleted);
      if (live.length > 0) {
        const opened = await this.vault.openRecords(live);
        for (let i = 0; i < live.length; i++) {
          const raw = opened[i];
          if (raw && typeof raw === "object") {
            out.push({
              id: live[i].id,
              version: live[i].version,
              seq: live[i].seq,
              data: raw as T,
            });
          }
        }
      }
      since = page.next;
      if (!page.more) break;
    }
    return out;
  }

  async getRecord<T = Record<string, unknown>>(source: Source, id: string): Promise<DecryptedRecord<T> | null> {
    const { data, status } = await this.request<RemoteRecord>(source, `records/${encodeURIComponent(id)}`, {
      allowStatus: [404],
    });
    if (status === 404 || data.deleted) return null;
    const [opened] = await this.vault.openRecords([{ id: data.id, ciphertext: data.ciphertext }]);
    if (!opened || typeof opened !== "object") {
      throw new CliError("decrypt_failed", `Could not decrypt record ${source}/${id}`);
    }
    return { id: data.id, version: data.version, seq: data.seq, data: opened as T };
  }

  async putRecord(
    source: Source,
    id: string,
    baseVersion: number,
    value: unknown,
    category: "record" | "file" | "trash" = "record",
  ): Promise<Written> {
    const ciphertext = await this.vault.sealRecord(id, value);
    const { data } = await this.request<Written>(source, `records/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: { base_version: baseVersion, ciphertext, category },
    });
    return data;
  }

  async deleteRecord(source: Source, id: string, baseVersion: number): Promise<Written> {
    const { data } = await this.request<Written>(
      source,
      `records/${encodeURIComponent(id)}?base_version=${baseVersion}`,
      { method: "DELETE", body: {} },
    );
    return data;
  }

  // ── Encrypted Blobs (Single-part & Multipart) ─────────────────────────

  async blobsInfo(source: Source): Promise<{ enabled: boolean; max_bytes: number }> {
    const { data } = await this.request<{ enabled: boolean; max_bytes: number }>(source, "blobs");
    return data;
  }

  async uploadBlob(source: Source, id: string, rawBytes: Uint8Array): Promise<void> {
    const sealed = await this.vault.sealBlob(id, rawBytes);
    const { data: reserved } = await this.request<{ url: string }>(source, "blobs", {
      body: { id, size: sealed.length },
    });

    if (sealed.length <= MULTIPART_PART_BYTES || source !== "drive") {
      const putRes = await fetch(reserved.url, { method: "PUT", body: Buffer.from(sealed) });
      if (!putRes.ok) {
        throw new CliError("blob_upload_failed", `Blob upload failed with HTTP ${putRes.status}`, { status: putRes.status });
      }
      await this.request(source, `blobs/${encodeURIComponent(id)}/commit`, { body: {} });
      return;
    }

    // Multipart upload for Drive blobs > 8 MiB
    const { data: partUrls } = await this.request<string[]>(source, `blobs/${encodeURIComponent(id)}/parts`, {
      body: {},
    });
    const tags: string[] = [];
    for (let i = 0; i < partUrls.length; i++) {
      const slice = sealed.subarray(i * MULTIPART_PART_BYTES, (i + 1) * MULTIPART_PART_BYTES);
      const partRes = await fetch(partUrls[i], { method: "PUT", body: Buffer.from(slice) });
      if (!partRes.ok) {
        throw new CliError("blob_upload_failed", `Multipart part ${i + 1} failed with HTTP ${partRes.status}`, {
          status: partRes.status,
        });
      }
      const etag = partRes.headers.get("etag") ?? "";
      tags.push(etag);
    }
    await this.request(source, `blobs/${encodeURIComponent(id)}/parts`, { body: { tags } });
    await this.request(source, `blobs/${encodeURIComponent(id)}/commit`, { body: {} });
  }

  async downloadBlob(source: Source, id: string): Promise<Uint8Array> {
    const { data } = await this.request<{ url: string }>(source, `blobs/${encodeURIComponent(id)}`);
    const res = await fetch(data.url);
    if (!res.ok) {
      throw new CliError("blob_download_failed", `Blob download failed with HTTP ${res.status}`, { status: res.status });
    }
    const raw = new Uint8Array(await res.arrayBuffer());
    const opened = await this.vault.openBlob(id, raw);
    if (!opened) {
      throw new CliError("blob_decrypt_failed", `Failed to decrypt blob ${source}/${id}`);
    }
    return opened;
  }

  async deleteBlob(source: Source, id: string): Promise<void> {
    await this.request(source, `blobs/${encodeURIComponent(id)}`, { method: "DELETE", body: {}, allowStatus: [404] });
  }

  // ── Tasks Reminders ───────────────────────────────────────────────────

  async listReminders(): Promise<ReminderRow[]> {
    const { data } = await this.request<ReminderRow[]>("tasks", "reminders");
    return data;
  }

  async setReminder(recordId: string, fireAt: string | null): Promise<void> {
    await this.request("tasks", `reminders/${encodeURIComponent(recordId)}`, {
      method: "PUT",
      body: { fire_at: fireAt },
    });
  }

  // ── Shares (Drive / Notes) ────────────────────────────────────────────

  async listShares(source: "drive" | "notes"): Promise<OwnerShare[]> {
    const { data } = await this.request<OwnerShare[]>(source, "shares");
    return data;
  }

  async createShare(
    source: "drive" | "notes",
    body: { token: string; item_id: string; public: boolean; owner_key: string; ciphertext: string; expires_at?: number | null },
  ): Promise<OwnerShare> {
    const { data } = await this.request<OwnerShare>(source, "shares", { body });
    return data;
  }

  async deleteShare(source: "drive" | "notes", shareId: string): Promise<void> {
    await this.request(source, `shares/${encodeURIComponent(shareId)}`, { method: "DELETE", body: {} });
  }
}
