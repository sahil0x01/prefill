import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  COVERS,
  isFile,
  isJournal,
  isPage,
  MAX_PRINTS,
  PAGE_COUNTS,
  PAPERS,
  PENS,
  SIZES,
  type Entry,
  type FileRec,
  type Journal,
  type Page,
} from "../../../prefill-journal/apps/journal-web/src/journal/types.ts";
import { destinationError, entryText } from "../../../prefill-journal/apps/journal-web/src/journal/entries.ts";
import { dayKey } from "../../../prefill-tasks/apps/tasks-web/src/tasks/dates.ts";
import { boolFlag, CliError, flag, hasFlag, numFlag, parseCliArgs, readTextInput, requirePositional } from "../args.ts";
import { MAX_INLINE_FILE_BYTES, PrefillClient } from "../client.ts";
import { guessMime } from "../mime.ts";

type LoadedJournal = {
  journals: Entry<Journal>[];
  pages: Entry<Page>[];
  files: Entry<FileRec>[];
};

async function loadAll(client: PrefillClient): Promise<LoadedJournal> {
  const rows = await client.listRecords<Record<string, unknown>>("journal");
  const journals: Entry<Journal>[] = [];
  const pages: Entry<Page>[] = [];
  const files: Entry<FileRec>[] = [];
  for (const r of rows) {
    if ("driveTrash" in r.data && r.data.driveTrash) continue;
    const entry = { id: r.id, version: r.version, data: r.data as unknown as Journal | Page | FileRec };
    if (isJournal(entry)) journals.push(entry);
    else if (isPage(entry)) pages.push(entry);
    else if (isFile(entry)) files.push(entry);
  }
  journals.sort((a, b) => a.data.created - b.data.created);
  pages.sort((a, b) => b.data.day.localeCompare(a.data.day));
  return { journals, pages, files };
}

async function ensureJournal(client: PrefillClient, journals: Entry<Journal>[], ref?: string): Promise<Entry<Journal>> {
  const live = journals.filter((j) => !j.data.trashed);
  if (ref) {
    const byId = live.find((j) => j.id === ref);
    if (byId) return byId;
    const byName = live.find((j) => j.data.name.toLowerCase() === ref.toLowerCase());
    if (byName) return byName;
    throw new CliError("not_found", `Journal not found: ${ref}`);
  }
  const active = live.find((j) => !j.data.shelved) ?? live[0];
  if (active) return active;

  // Auto-create default "Daily" journal just like the web app does
  const id = randomUUID();
  const data: Journal = {
    type: "journal",
    name: "Daily",
    cover: "leather",
    size: "a5",
    paper: "lined",
    pages: 192,
    band: true,
    ribbon: true,
    prompts: false,
    colour: false,
    volume: 1,
    created: Date.now(),
  };
  const written = await client.putRecord("journal", id, 0, data, "record");
  return { id, version: written.version, data };
}

function normalizeDay(day: string): string {
  if (day.toLowerCase() === "today") return dayKey(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new CliError("invalid_argument", `Expected date as YYYY-MM-DD or "today", got ${JSON.stringify(day)}`);
  }
  return day;
}

export async function runJournal(client: PrefillClient, argv: string[]): Promise<unknown> {
  const [sub = "list", ...rest] = argv;
  const parsed = parseCliArgs(rest, ["starred", "trash"]);

  switch (sub) {
    case "journals": {
      const action = parsed.positionals[0];
      const { journals, pages } = await loadAll(client);
      if (!action || action === "list") {
        const live = journals.filter((j) => !j.data.trashed);
        return {
          ok: true,
          journals: live.map((j) => ({
            id: j.id,
            version: j.version,
            ...j.data,
            entryCount: pages.filter((p) => !p.data.trashed && p.data.journal === j.id).length,
          })),
        };
      }
      if (action === "create") {
        const name = requirePositional(parsed, 1, "name");
        const cover = (flag(parsed, "cover") ?? "leather") as Journal["cover"];
        const size = (flag(parsed, "size") ?? "a5") as Journal["size"];
        const paper = (flag(parsed, "paper") ?? "lined") as Journal["paper"];
        const pagesCount = (numFlag(parsed, "pages") ?? 192) as Journal["pages"];
        if (!COVERS.includes(cover)) throw new CliError("invalid_argument", `Invalid cover: ${cover}`);
        if (!SIZES.includes(size)) throw new CliError("invalid_argument", `Invalid size: ${size}`);
        if (!PAPERS.includes(paper)) throw new CliError("invalid_argument", `Invalid paper: ${paper}`);
        if (!PAGE_COUNTS.includes(pagesCount)) throw new CliError("invalid_argument", `Invalid pages: ${pagesCount}`);

        const id = randomUUID();
        const data: Journal = {
          type: "journal",
          name,
          cover,
          size,
          paper,
          pages: pagesCount,
          band: true,
          ribbon: true,
          prompts: false,
          colour: false,
          volume: 1,
          created: Date.now(),
        };
        const written = await client.putRecord("journal", id, 0, data, "record");
        return { ok: true, action: "journals:create", journal: { id, version: written.version, ...data } };
      }
      throw new CliError("unknown_command", `Unknown journals action: ${action}`);
    }

    case "list": {
      const { journals, pages, files } = await loadAll(client);
      const showTrash = hasFlag(parsed, "trash");
      const jRef = flag(parsed, "journal");
      const from = flag(parsed, "from");
      const to = flag(parsed, "to");
      const mood = flag(parsed, "mood");
      const starred = boolFlag(parsed, "starred");
      const search = flag(parsed, "search")?.toLowerCase();

      const fileName = (id: string) => files.find((f) => f.id === id)?.data.name ?? "";
      const journalNames = new Map(journals.map((j) => [j.id, j.data.name]));

      let result = pages.filter((p) => (showTrash ? Boolean(p.data.trashed) : !p.data.trashed));
      if (jRef) {
        const j = await ensureJournal(client, journals, jRef);
        result = result.filter((p) => p.data.journal === j.id);
      }
      if (from) result = result.filter((p) => p.data.day >= from);
      if (to) result = result.filter((p) => p.data.day <= to);
      if (mood) result = result.filter((p) => p.data.mood === mood);
      if (starred !== undefined) result = result.filter((p) => Boolean(p.data.starred) === starred);
      if (search) result = result.filter((p) => entryText(p.data, fileName).toLowerCase().includes(search));

      return {
        ok: true,
        count: result.length,
        entries: result.map((p) => ({
          id: p.id,
          version: p.version,
          journal: p.data.journal,
          journalName: journalNames.get(p.data.journal) ?? null,
          day: p.data.day,
          mood: p.data.mood ?? null,
          starred: Boolean(p.data.starred),
          printsCount: p.data.prints?.length ?? 0,
          preview: p.data.body.slice(0, 160),
          created: p.data.created,
          updated: p.data.updated,
        })),
      };
    }

    case "get": {
      const ref = requirePositional(parsed, 0, "dayOrId");
      const { journals, pages } = await loadAll(client);
      const jRef = flag(parsed, "journal");

      let entry: Entry<Page> | undefined;
      if (ref.toLowerCase() === "today" || /^\d{4}-\d{2}-\d{2}$/.test(ref)) {
        const day = normalizeDay(ref);
        const j = jRef ? await ensureJournal(client, journals, jRef) : journals.find((x) => !x.data.trashed && !x.data.shelved);
        entry = pages.find((p) => !p.data.trashed && p.data.day === day && (!j || p.data.journal === j.id));
      } else {
        entry = pages.find((p) => p.id === ref);
      }
      if (!entry) throw new CliError("not_found", `Journal entry not found: ${ref}`, { status: 404 });
      return { ok: true, entry: { id: entry.id, version: entry.version, ...entry.data } };
    }

    case "write": {
      const day = normalizeDay(requirePositional(parsed, 0, "day"));
      const { journals, pages } = await loadAll(client);
      const journal = await ensureJournal(client, journals, flag(parsed, "journal"));
      const existing = pages.find((p) => !p.data.trashed && p.data.journal === journal.id && p.data.day === day);

      const bodyArg = await readTextInput(flag(parsed, "body"));
      const appendArg = await readTextInput(flag(parsed, "append"));
      const mood = flag(parsed, "mood");
      const pen = flag(parsed, "pen") as Page["pen"] | undefined;
      const starred = boolFlag(parsed, "starred");
      if (pen && !PENS.includes(pen)) throw new CliError("invalid_argument", `Invalid pen: ${pen}`);

      const now = Date.now();
      if (existing) {
        const nextBody =
          bodyArg !== undefined
            ? bodyArg
            : appendArg !== undefined
              ? existing.data.body
                ? `${existing.data.body}\n\n${appendArg}`
                : appendArg
              : existing.data.body;
        const updated: Page = {
          ...existing.data,
          body: nextBody,
          updated: now,
          ...(mood !== undefined ? { mood: mood || undefined } : {}),
          ...(pen !== undefined ? { pen } : {}),
          ...(starred !== undefined ? { starred: starred || undefined } : {}),
        };
        const written = await client.putRecord("journal", existing.id, existing.version, updated, "record");
        return { ok: true, action: "write", created: false, entry: { id: existing.id, version: written.version, ...updated } };
      }

      const err = destinationError(journal, day, dayKey(new Date()), pages);
      if (err) throw new CliError("invalid_entry", err);

      const id = randomUUID();
      const body = bodyArg ?? appendArg ?? "";
      const data: Page = {
        type: "page",
        journal: journal.id,
        day,
        body,
        created: now,
        updated: now,
        ...(mood ? { mood } : {}),
        ...(pen ? { pen } : {}),
        ...(starred ? { starred: true } : {}),
      };
      const written = await client.putRecord("journal", id, 0, data, "record");
      return { ok: true, action: "write", created: true, entry: { id, version: written.version, ...data } };
    }

    case "trash": {
      const ref = requirePositional(parsed, 0, "dayOrId");
      const { journals, pages } = await loadAll(client);
      let entry: Entry<Page> | undefined;
      if (ref.toLowerCase() === "today" || /^\d{4}-\d{2}-\d{2}$/.test(ref)) {
        const day = normalizeDay(ref);
        const j = flag(parsed, "journal") ? await ensureJournal(client, journals, flag(parsed, "journal")) : undefined;
        entry = pages.find((p) => !p.data.trashed && p.data.day === day && (!j || p.data.journal === j.id));
      } else {
        entry = pages.find((p) => p.id === ref);
      }
      if (!entry) throw new CliError("not_found", `Journal entry not found: ${ref}`, { status: 404 });
      const updated: Page = { ...entry.data, trashed: Date.now() };
      const written = await client.putRecord("journal", entry.id, entry.version, updated, "trash");
      return { ok: true, action: "trash", id: entry.id, version: written.version };
    }

    case "restore": {
      const id = requirePositional(parsed, 0, "id");
      const { pages } = await loadAll(client);
      const entry = pages.find((p) => p.id === id);
      if (!entry) throw new CliError("not_found", `Journal entry not found: ${id}`, { status: 404 });
      const next: Page = { ...entry.data };
      delete next.trashed;
      const written = await client.putRecord("journal", entry.id, entry.version, next, "record");
      return { ok: true, action: "restore", id: entry.id, version: written.version };
    }

    case "purge": {
      const id = requirePositional(parsed, 0, "id");
      const { pages } = await loadAll(client);
      const entry = pages.find((p) => p.id === id);
      if (!entry) throw new CliError("not_found", `Journal entry not found: ${id}`, { status: 404 });
      await client.deleteRecord("journal", entry.id, entry.version);
      return { ok: true, action: "purge", id: entry.id };
    }

    case "search": {
      const query = requirePositional(parsed, 0, "query").toLowerCase();
      const { pages, files } = await loadAll(client);
      const fileName = (id: string) => files.find((f) => f.id === id)?.data.name ?? "";
      const matches = pages
        .filter((p) => !p.data.trashed && entryText(p.data, fileName).toLowerCase().includes(query))
        .map((p) => ({
          id: p.id,
          day: p.data.day,
          journal: p.data.journal,
          mood: p.data.mood ?? null,
          snippet: p.data.body.slice(0, 200),
        }));
      return { ok: true, query, count: matches.length, matches };
    }

    case "attach": {
      const ref = requirePositional(parsed, 0, "dayOrId");
      const filePath = requirePositional(parsed, 1, "filePath");
      const { journals, pages } = await loadAll(client);
      let entry: Entry<Page> | undefined;
      if (ref.toLowerCase() === "today" || /^\d{4}-\d{2}-\d{2}$/.test(ref)) {
        const day = normalizeDay(ref);
        const j = flag(parsed, "journal") ? await ensureJournal(client, journals, flag(parsed, "journal")) : undefined;
        entry = pages.find((p) => !p.data.trashed && p.data.day === day && (!j || p.data.journal === j.id));
      } else {
        entry = pages.find((p) => p.id === ref);
      }
      if (!entry) throw new CliError("not_found", `Journal entry not found: ${ref}`, { status: 404 });
      const prints = entry.data.prints ?? [];
      if (prints.length >= MAX_PRINTS) {
        throw new CliError("max_prints", `A journal page can hold at most ${MAX_PRINTS} prints.`);
      }

      const bytes = new Uint8Array(await readFile(filePath));
      const name = flag(parsed, "name") ?? basename(filePath);
      const mime = flag(parsed, "mime") ?? guessMime(name);
      const caption = flag(parsed, "caption");
      const fileId = randomUUID();
      const now = Date.now();
      const info = await client.blobsInfo("journal");

      let fileRec: FileRec;
      if (info.enabled) {
        await client.uploadBlob("journal", fileId, bytes);
        fileRec = { type: "file", name, mime, size: bytes.length, data: "", ext: true, created: now };
      } else {
        if (bytes.length > MAX_INLINE_FILE_BYTES) {
          throw new CliError("file_too_large", `File exceeds inline limit (${MAX_INLINE_FILE_BYTES} bytes).`);
        }
        fileRec = { type: "file", name, mime, size: bytes.length, data: Buffer.from(bytes).toString("base64"), created: now };
      }
      await client.putRecord("journal", fileId, 0, fileRec, "file");

      const print = {
        file: fileId,
        style: "instant" as const,
        stick: "tape" as const,
        x: 0.5,
        y: 0.5,
        tilt: 0,
        ...(caption ? { caption } : {}),
      };
      const updated: Page = { ...entry.data, prints: [...prints, print], updated: now };
      const written = await client.putRecord("journal", entry.id, entry.version, updated, "record");
      return {
        ok: true,
        action: "attach",
        file: { id: fileId, name, mime, size: bytes.length },
        entry: { id: entry.id, version: written.version, day: updated.day },
      };
    }

    default:
      throw new CliError(
        "unknown_command",
        `Unknown journal subcommand: ${sub}. Expected journals, list, get, write, trash, restore, purge, search, attach.`,
      );
  }
}
