import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { main } from "../cli.ts";

type StoredRec = { id: string; version: number; seq: number; deleted: boolean; ciphertext: string; category: string };

/**
 * In-memory zero-knowledge Prefill API server implementing the exact wire protocol of
 * accounts-api, notes-api, drive-api, journal-api, and tasks-api.
 * Verifies that all 7 products work end-to-end through real libsodium E2EE + CLI commands.
 */
async function startMockPrefillServer() {
  type Account = {
    id: string;
    email: string;
    auth_key: string;
    kdf: Record<string, unknown>;
    keys: Record<string, string>;
  };
  const accounts = new Map<string, Account>();
  const sessions = new Map<string, string>(); // token -> email
  const records = new Map<string, Map<string, StoredRec>>(); // source -> id -> rec
  const seqBySource = new Map<string, number>();
  const blobs = new Map<string, Uint8Array>(); // `${source}/${id}` -> encrypted bytes
  const shares = new Map<string, Record<string, unknown>>();

  for (const s of ["drive", "notes", "journal", "tasks"]) {
    records.set(s, new Map());
    seqBySource.set(s, 0);
  }

  const readBody = async (req: IncomingMessage): Promise<Buffer> => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
    return Buffer.concat(chunks);
  };

  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
  };

  const authedAccount = (req: IncomingMessage): Account | null => {
    const cookie = req.headers.cookie ?? "";
    const m = cookie.match(/prefill_session=([^;]+)/);
    const email = m ? sessions.get(m[1]) : undefined;
    return email ? (accounts.get(email) ?? null) : null;
  };

  let baseUrl = "";
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", baseUrl || "http://127.0.0.1");
    const method = req.method ?? "GET";

    // Direct presigned blob upload/download endpoint
    if (url.pathname.startsWith("/_blob/")) {
      const key = decodeURIComponent(url.pathname.slice("/_blob/".length));
      if (method === "PUT") {
        const buf = await readBody(req);
        blobs.set(key, new Uint8Array(buf));
        res.writeHead(200, { etag: '"mock-etag"' });
        res.end();
        return;
      }
      if (method === "GET") {
        const data = blobs.get(key);
        if (!data) return json(res, 404, { error: "not_found" });
        res.writeHead(200, { "content-type": "application/octet-stream" });
        res.end(Buffer.from(data));
        return;
      }
    }

    const parts = url.pathname.split("/").filter(Boolean);
    const source = parts[0];
    if (!["drive", "notes", "journal", "tasks"].includes(source) || parts[1] !== "api") {
      return json(res, 404, { error: "not_found" });
    }
    const sub = parts.slice(2).join("/");

    // Auth routes
    if (sub === "auth/prelogin" && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8"));
      const acct = accounts.get(body.email);
      if (!acct) return json(res, 404, { error: "not_found" });
      return json(res, 200, acct.kdf);
    }
    if (sub === "auth/signup" && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8"));
      const acct: Account = {
        id: randomUUID(),
        email: body.email,
        auth_key: body.auth_key,
        kdf: body.kdf,
        keys: body.keys,
      };
      accounts.set(acct.email, acct);
      const token = randomUUID();
      sessions.set(token, acct.email);
      return json(
        res,
        200,
        {
          user: { id: acct.id, email: acct.email, email_verified: true, recovery_key_set: true },
          plan: { id: "free", name: "Free", storage_limit_bytes: 100 * 1024 * 1024, storage_used_bytes: 0 },
          kdf: acct.kdf,
          keys: acct.keys,
        },
        { "set-cookie": `prefill_session=${token}; Path=/; HttpOnly` },
      );
    }
    if (sub === "auth/login" && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8"));
      const acct = accounts.get(body.email);
      if (!acct || acct.auth_key !== body.auth_key) return json(res, 401, { error: "invalid_credentials" });
      const token = randomUUID();
      sessions.set(token, acct.email);
      return json(
        res,
        200,
        {
          user: { id: acct.id, email: acct.email, email_verified: true, recovery_key_set: true },
          plan: { id: "free", name: "Free", storage_limit_bytes: 100 * 1024 * 1024, storage_used_bytes: 0 },
          kdf: acct.kdf,
          keys: acct.keys,
        },
        { "set-cookie": `prefill_session=${token}; Path=/; HttpOnly` },
      );
    }
    if (sub === "auth/logout" && method === "POST") {
      const cookie = req.headers.cookie ?? "";
      const m = cookie.match(/prefill_session=([^;]+)/);
      if (m) sessions.delete(m[1]);
      return json(res, 200, { ok: true });
    }

    const acct = authedAccount(req);
    if (!acct) return json(res, 401, { error: "unauthorized" });

    if (sub === "account/me" && method === "GET") {
      return json(res, 200, {
        user: { id: acct.id, email: acct.email, email_verified: true, recovery_key_set: true },
        plan: { id: "free", name: "Free", storage_limit_bytes: 100 * 1024 * 1024, storage_used_bytes: 0 },
        kdf: acct.kdf,
        keys: acct.keys,
      });
    }

    // Records routes
    const store = records.get(source)!;
    if (sub === "records" && method === "GET") {
      const since = Number(url.searchParams.get("since") ?? "0");
      const list = [...store.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
      const next = list.length ? list[list.length - 1].seq : since;
      return json(res, 200, { records: list, next, more: false });
    }
    if (parts[2] === "records" && parts[3]) {
      const id = decodeURIComponent(parts[3]);
      if (method === "GET") {
        const rec = store.get(id);
        if (!rec || rec.deleted) return json(res, 404, { error: "not_found" });
        return json(res, 200, rec);
      }
      if (method === "PUT") {
        const body = JSON.parse((await readBody(req)).toString("utf8"));
        const cur = store.get(id);
        const curVer = cur && !cur.deleted ? cur.version : 0;
        if (body.base_version !== curVer) return json(res, 409, { error: "version_conflict" });
        const seq = (seqBySource.get(source) ?? 0) + 1;
        seqBySource.set(source, seq);
        const next: StoredRec = {
          id,
          version: curVer + 1,
          seq,
          deleted: false,
          ciphertext: body.ciphertext,
          category: body.category ?? "record",
        };
        store.set(id, next);
        return json(res, 200, { version: next.version, seq, storage_used_bytes: 1024 });
      }
      if (method === "DELETE") {
        const baseVer = Number(url.searchParams.get("base_version") ?? "0");
        const cur = store.get(id);
        if (!cur || cur.deleted) return json(res, 404, { error: "not_found" });
        if (baseVer !== cur.version) return json(res, 409, { error: "version_conflict" });
        const seq = (seqBySource.get(source) ?? 0) + 1;
        seqBySource.set(source, seq);
        store.set(id, { ...cur, deleted: true, version: cur.version + 1, seq, ciphertext: "" });
        return json(res, 200, { version: cur.version + 1, seq, storage_used_bytes: 0 });
      }
    }

    // Blobs routes
    if (sub === "blobs" && method === "GET") {
      return json(res, 200, { enabled: true, max_bytes: 100 * 1024 * 1024 });
    }
    if (sub === "blobs" && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8"));
      return json(res, 200, { url: `${baseUrl}/_blob/${encodeURIComponent(`${source}/${body.id}`)}` });
    }
    if (parts[2] === "blobs" && parts[3] && parts[4] === "commit" && method === "POST") {
      return json(res, 200, { ok: true });
    }
    if (parts[2] === "blobs" && parts[3] && !parts[4]) {
      const id = decodeURIComponent(parts[3]);
      const key = `${source}/${id}`;
      if (method === "GET") return json(res, 200, { url: `${baseUrl}/_blob/${encodeURIComponent(key)}` });
      if (method === "DELETE") {
        blobs.delete(key);
        return json(res, 200, { ok: true });
      }
    }

    // Shares routes
    if (sub === "shares" && method === "GET") {
      return json(res, 200, [...shares.values()]);
    }
    if (sub === "shares" && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8"));
      const share = { id: randomUUID(), ...body, revision: 1, updated_at: Date.now(), expires_at: null, grants: [] };
      shares.set(share.id, share);
      return json(res, 200, share);
    }
    if (parts[2] === "shares" && parts[3] && method === "DELETE") {
      shares.delete(parts[3]);
      return json(res, 200, { ok: true });
    }

    return json(res, 404, { error: "not_found" });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  baseUrl = `http://127.0.0.1:${addr.port}`;
  return { baseUrl, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

async function runCli(argv: string[]): Promise<{ code: number; json: Record<string, unknown> }> {
  let buf = "";
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    buf += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  try {
    const code = await main([...argv, "--json"]);
    return { code, json: buf.trim() ? JSON.parse(buf.trim()) : {} };
  } finally {
    process.stdout.write = origWrite;
  }
}

test("end-to-end headless CLI across auth + all 7 products with real E2EE", async () => {
  const srv = await startMockPrefillServer();
  const workDir = await mkdtemp(join(tmpdir(), "prefill-cli-e2e-"));
  const prevSession = process.env.PREFILL_SESSION_FILE;
  process.env.PREFILL_SESSION_FILE = join(workDir, "session.json");

  try {
    // 1. Auth: signup, status, logout, login
    const signup = await runCli([
      "auth",
      "signup",
      "--url",
      srv.baseUrl,
      "--email",
      "agent@prefill.test",
      "--password",
      "correct horse battery staple",
    ]);
    assert.equal(signup.code, 0);
    assert.equal(signup.json.ok, true);
    assert.equal(typeof signup.json.recoveryKey, "string");

    const status = await runCli(["auth", "status"]);
    assert.equal(status.code, 0);
    assert.equal((status.json.user as { email: string }).email, "agent@prefill.test");

    assert.equal((await runCli(["auth", "logout"])).code, 0);
    const login = await runCli([
      "auth",
      "login",
      "--url",
      srv.baseUrl,
      "--email",
      "agent@prefill.test",
      "--password",
      "correct horse battery staple",
    ]);
    assert.equal(login.code, 0);

    // 2. Tasks
    const taskList = await runCli(["tasks", "lists", "create", "Engineering"]);
    assert.equal(taskList.code, 0);
    const createdTask = await runCli([
      "tasks",
      "create",
      "Ship headless CLI tomorrow 9am #agents /Engineering !3",
      "--quick",
    ]);
    assert.equal(createdTask.code, 0);
    const taskObj = createdTask.json.task as { id: string; title: string; priority: number; tags: string[]; listName: string };
    assert.equal(taskObj.priority, 3);
    assert.deepEqual(taskObj.tags, ["agents"]);
    assert.equal(taskObj.listName, "Engineering");

    const subAdd = await runCli(["tasks", "subtask", "add", taskObj.id, "Write E2E tests"]);
    assert.equal(subAdd.code, 0);
    const completed = await runCli(["tasks", "complete", taskObj.id]);
    assert.equal(completed.code, 0);
    assert.notEqual((completed.json.task as { done: number | null }).done, null);

    // 3. Notes
    const nb = await runCli(["notes", "notebooks", "create", "Architecture"]);
    assert.equal(nb.code, 0);
    const note = await runCli([
      "notes",
      "create",
      "Headless Design",
      "--notebook",
      "Architecture",
      "--body",
      "# Overview\nZero-knowledge CLI.",
    ]);
    assert.equal(note.code, 0);
    const noteId = (note.json.page as { id: string }).id;
    const noteUpdated = await runCli(["notes", "update", noteId, "--append", "- Works across 7 products"]);
    assert.equal(noteUpdated.code, 0);
    const noteSearch = await runCli(["notes", "search", "Zero-knowledge"]);
    assert.equal(noteSearch.code, 0);
    assert.equal(noteSearch.json.count, 1);

    // 4. Journal
    const jWrite = await runCli([
      "journal",
      "write",
      "today",
      "--body",
      "Built the headless CLI today.",
      "--mood",
      "bright",
    ]);
    assert.equal(jWrite.code, 0);
    const jGet = await runCli(["journal", "get", "today"]);
    assert.equal(jGet.code, 0);
    assert.equal((jGet.json.entry as { mood: string }).mood, "bright");
    assert.match((jGet.json.entry as { body: string }).body, /Built the headless CLI/);

    // 5. Drive (folder, encrypted blob upload/download, move, share)
    const folder = await runCli(["drive", "mkdir", "Reports"]);
    assert.equal(folder.code, 0);
    const folderId = (folder.json.folder as { id: string }).id;

    const samplePath = join(workDir, "sample.txt");
    await writeFile(samplePath, "Secret encrypted drive payload!", "utf8");
    const uploaded = await runCli(["drive", "upload", samplePath, "--parent", folderId]);
    assert.equal(uploaded.code, 0);
    const fileId = (uploaded.json.item as { id: string }).id;

    const downloadedPath = join(workDir, "downloaded.txt");
    const dl = await runCli(["drive", "download", fileId, downloadedPath]);
    assert.equal(dl.code, 0);
    assert.equal(await readFile(downloadedPath, "utf8"), "Secret encrypted drive payload!");

    const share = await runCli(["drive", "share", "create", fileId, "--public"]);
    assert.equal(share.code, 0);
    assert.match(String(share.json.url), /#k=/);

    // 6. Docs (Markdown <-> TipTap JSON + DOCX export)
    const docCreated = await runCli([
      "docs",
      "create",
      "Q4 Spec",
      "--body",
      "# Q4 Spec\n\nAll **7 products** work headlessly.",
      "--style",
      "editorial",
      "--goal",
      "500",
    ]);
    assert.equal(docCreated.code, 0);
    const docId = (docCreated.json.doc as { id: string }).id;

    const docGet = await runCli(["docs", "get", docId, "--format", "markdown"]);
    assert.equal(docGet.code, 0);
    assert.match(String((docGet.json.doc as { content: string }).content), /\*\*7 products\*\*/);

    const docxPath = join(workDir, "q4-spec.docx");
    const docExp = await runCli(["docs", "export", docId, docxPath, "--format", "docx"]);
    assert.equal(docExp.code, 0);
    const docxBytes = await readFile(docxPath);
    assert.equal(docxBytes[0], 0x50); // ZIP 'P'
    assert.equal(docxBytes[1], 0x4b); // ZIP 'K'

    // 7. Sheets (IronCalc WASM formulas + range + CSV/XLSX export)
    const sheetCreated = await runCli(["sheets", "create", "Budget 2026"]);
    assert.equal(sheetCreated.code, 0);
    const sheetId = (sheetCreated.json.sheet as { id: string }).id;

    const setRange = await runCli([
      "sheets",
      "set-range",
      sheetId,
      "A1",
      "--values",
      JSON.stringify([
        ["Item", "Cost"],
        ["Server", 40],
        ["Storage", 15],
        ["Total", "=SUM(B2:B3)"],
      ]),
    ]);
    assert.equal(setRange.code, 0);

    const sheetRead = await runCli(["sheets", "read", sheetId]);
    assert.equal(sheetRead.code, 0);
    assert.equal((sheetRead.json.cells as Record<string, string>)["B4"], "55");

    const xlsxPath = join(workDir, "budget.xlsx");
    const sheetExp = await runCli(["sheets", "export", sheetId, xlsxPath, "--format", "xlsx"]);
    assert.equal(sheetExp.code, 0);
    assert.equal((await readFile(xlsxPath))[0], 0x50);

    // 8. Books (EPUB upload, TOC/chapter reading, progress, highlights/marks, notebook export)
    const epubPath = join(workDir, "agents.epub");
    const epubBytes = zipSync({
      "META-INF/container.xml": strToU8(
        `<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>`,
      ),
      "content.opf": strToU8(
        `<package><metadata><dc:title>Agent Handbook</dc:title><dc:creator>Sahil</dc:creator></metadata>` +
          `<manifest><item id="c1" href="c1.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
      ),
      "c1.xhtml": strToU8(`<html><body><h1>Intro</h1><p>Agents love clean CLIs.</p></body></html>`),
    });
    await writeFile(epubPath, epubBytes);

    const bookAdded = await runCli(["books", "add", epubPath, "--title", "Agent Handbook", "--author", "Sahil"]);
    assert.equal(bookAdded.code, 0);
    const bookId = (bookAdded.json.book as { id: string }).id;

    const bookRead = await runCli(["books", "read", bookId, "--page", "0"]);
    assert.equal(bookRead.code, 0);
    assert.match((bookRead.json.chapter as { text: string }).text, /Agents love clean CLIs/);

    const markAdded = await runCli([
      "books",
      "marks",
      "add",
      bookId,
      "--page",
      "0",
      "--kind",
      "Highlight",
      "--quote",
      "Agents love clean CLIs.",
      "--note",
      "Core design principle",
    ]);
    assert.equal(markAdded.code, 0);

    const exportedNotes = await runCli(["books", "export-notes", bookId, "--format", "md"]);
    assert.equal(exportedNotes.code, 0);
    assert.match(String(exportedNotes.json.content), /Agents love clean CLIs/);
    assert.match(String(exportedNotes.json.content), /Core design principle/);
  } finally {
    if (prevSession === undefined) delete process.env.PREFILL_SESSION_FILE;
    else process.env.PREFILL_SESSION_FILE = prevSession;
    await srv.close();
    await rm(workDir, { recursive: true, force: true });
  }
});
