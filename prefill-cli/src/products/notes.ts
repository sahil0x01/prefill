import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Entry, FileRec, Notebook, Page } from "../../../prefill-notes/apps/notes-web/src/notes/types.ts";
import { canMoveFolder, pathOf, subtree, trashGroups } from "../../../prefill-notes/apps/notes-web/src/notes/tree.ts";
import { plainText, wordCount } from "../../../prefill-notes/apps/notes-web/src/notes/text.ts";
import { backlinks, linksOf } from "../../../prefill-notes/apps/notes-web/src/notes/links.ts";
import { boolFlag, CliError, flag, hasFlag, parseCliArgs, readTextInput, requirePositional } from "../args.ts";
import { MAX_INLINE_FILE_BYTES, PrefillClient } from "../client.ts";
import { guessMime } from "../mime.ts";

type LoadedNotes = {
  notebooks: Entry<Notebook>[];
  pages: Entry<Page>[];
  files: Entry<FileRec>[];
};

async function loadAll(client: PrefillClient): Promise<LoadedNotes> {
  const rows = await client.listRecords<Record<string, unknown>>("notes");
  const notebooks: Entry<Notebook>[] = [];
  const pages: Entry<Page>[] = [];
  const files: Entry<FileRec>[] = [];
  for (const r of rows) {
    if ("driveTrash" in r.data && r.data.driveTrash) continue;
    const type = r.data.type;
    if (type === "notebook" && typeof r.data.name === "string") {
      notebooks.push({ id: r.id, version: r.version, data: r.data as unknown as Notebook });
    } else if (type === "page" && typeof r.data.body === "string") {
      pages.push({ id: r.id, version: r.version, data: r.data as unknown as Page });
    } else if (type === "file" && typeof r.data.name === "string") {
      files.push({ id: r.id, version: r.version, data: r.data as unknown as FileRec });
    }
  }
  return { notebooks, pages, files };
}

function resolveNotebookId(notebooks: Entry<Notebook>[], ref: string | undefined): string {
  if (!ref || ref === "/" || ref.toLowerCase() === "root") return "";
  const live = notebooks.filter((n) => !n.data.trash);
  const byId = live.find((n) => n.id === ref);
  if (byId) return byId.id;
  const byName = live.find((n) => n.data.name.toLowerCase() === ref.toLowerCase());
  if (byName) return byName.id;
  throw new CliError("not_found", `Notebook not found: ${ref}`);
}

export async function runNotes(client: PrefillClient, argv: string[]): Promise<unknown> {
  const [sub = "list", ...rest] = argv;
  const parsed = parseCliArgs(rest, ["starred", "trash"]);

  switch (sub) {
    case "list": {
      const { notebooks, pages } = await loadAll(client);
      const showTrash = hasFlag(parsed, "trash");
      const starredOnly = boolFlag(parsed, "starred");
      const nbRef = flag(parsed, "notebook");
      const search = flag(parsed, "search")?.toLowerCase();

      if (showTrash) {
        const groups = trashGroups([...notebooks, ...pages]);
        return { ok: true, trash: groups };
      }

      let result = pages.filter((p) => !p.data.trash);
      if (nbRef !== undefined) {
        const nbId = resolveNotebookId(notebooks, nbRef);
        result = result.filter((p) => p.data.notebook === nbId);
      }
      if (starredOnly !== undefined) {
        result = result.filter((p) => Boolean(p.data.starred) === starredOnly);
      }
      if (search) {
        result = result.filter(
          (p) => p.data.title.toLowerCase().includes(search) || plainText(p.data.body).toLowerCase().includes(search),
        );
      }
      result.sort((a, b) => (b.data.updated ?? 0) - (a.data.updated ?? 0));

      return {
        ok: true,
        count: result.length,
        pages: result.map((p) => ({
          id: p.id,
          version: p.version,
          title: p.data.title,
          notebook: p.data.notebook,
          notebookPath: p.data.notebook ? pathOf(notebooks, p.data.notebook).map((n) => n.data.name).join("/") : "",
          kind: p.data.kind ?? "markdown",
          starred: Boolean(p.data.starred),
          words: wordCount(p.data.body),
          created: p.data.created,
          updated: p.data.updated,
        })),
      };
    }

    case "get": {
      const id = requirePositional(parsed, 0, "id");
      const { notebooks, pages } = await loadAll(client);
      const page = pages.find((p) => p.id === id);
      if (!page) throw new CliError("not_found", `Note page not found: ${id}`, { status: 404 });
      const livePages = pages.filter((p) => !p.data.trash);
      return {
        ok: true,
        page: {
          id: page.id,
          version: page.version,
          ...page.data,
          notebookPath: page.data.notebook ? pathOf(notebooks, page.data.notebook).map((n) => n.data.name).join("/") : "",
          words: wordCount(page.data.body),
          links: linksOf(page.data.body),
          backlinks: backlinks(livePages, page.id).map((b) => ({ id: b.id, title: b.data.title })),
        },
      };
    }

    case "create": {
      const title = requirePositional(parsed, 0, "title");
      const { notebooks } = await loadAll(client);
      const notebook = resolveNotebookId(notebooks, flag(parsed, "notebook"));
      const body = (await readTextInput(flag(parsed, "body"))) ?? "";
      const starred = boolFlag(parsed, "starred");
      const paper = flag(parsed, "paper") as Page["paper"] | undefined;
      const font = flag(parsed, "font") as Page["font"] | undefined;
      const now = Date.now();
      const id = randomUUID();
      const data: Page = {
        type: "page",
        notebook,
        title,
        body,
        created: now,
        updated: now,
        ...(starred ? { starred: true } : {}),
        ...(paper ? { paper } : {}),
        ...(font ? { font } : {}),
      };
      const written = await client.putRecord("notes", id, 0, data, "record");
      return { ok: true, action: "create", page: { id, version: written.version, ...data } };
    }

    case "update": {
      const id = requirePositional(parsed, 0, "id");
      const { notebooks, pages } = await loadAll(client);
      const entry = pages.find((p) => p.id === id);
      if (!entry) throw new CliError("not_found", `Note page not found: ${id}`, { status: 404 });

      const updated: Page = { ...entry.data, updated: Date.now() };
      const title = flag(parsed, "title");
      if (title !== undefined) updated.title = title;
      const body = await readTextInput(flag(parsed, "body"));
      if (body !== undefined) updated.body = body;
      const append = await readTextInput(flag(parsed, "append"));
      if (append !== undefined) updated.body = updated.body ? `${updated.body}\n${append}` : append;
      const nbRef = flag(parsed, "notebook");
      if (nbRef !== undefined) updated.notebook = resolveNotebookId(notebooks, nbRef);
      const starred = boolFlag(parsed, "starred");
      if (starred !== undefined) updated.starred = starred || undefined;

      const written = await client.putRecord("notes", id, entry.version, updated, updated.trash ? "trash" : "record");
      return { ok: true, action: "update", page: { id, version: written.version, ...updated } };
    }

    case "trash": {
      const id = requirePositional(parsed, 0, "id");
      const { pages } = await loadAll(client);
      const entry = pages.find((p) => p.id === id);
      if (!entry) throw new CliError("not_found", `Note page not found: ${id}`, { status: 404 });
      const group = randomUUID();
      const updated: Page = {
        ...entry.data,
        trash: { group, at: Date.now(), name: entry.data.title || "Untitled" },
      };
      const written = await client.putRecord("notes", id, entry.version, updated, "trash");
      return { ok: true, action: "trash", id, group, version: written.version };
    }

    case "restore": {
      const groupOrId = requirePositional(parsed, 0, "groupOrId");
      const { notebooks, pages } = await loadAll(client);
      const all: Entry<Notebook | Page>[] = [...notebooks, ...pages];
      const targets = all.filter((e) => e.data.trash && (e.data.trash.group === groupOrId || e.id === groupOrId));
      if (targets.length === 0) throw new CliError("not_found", `No trashed note/notebook matches: ${groupOrId}`, { status: 404 });
      for (const t of targets) {
        const next = { ...t.data };
        delete next.trash;
        await client.putRecord("notes", t.id, t.version, next, "record");
      }
      return { ok: true, action: "restore", restored: targets.map((t) => t.id) };
    }

    case "purge": {
      const groupOrId = requirePositional(parsed, 0, "groupOrId");
      const { notebooks, pages } = await loadAll(client);
      const all: Entry<Notebook | Page>[] = [...notebooks, ...pages];
      const targets = all.filter((e) => e.id === groupOrId || e.data.trash?.group === groupOrId);
      if (targets.length === 0) throw new CliError("not_found", `No note/notebook matches: ${groupOrId}`, { status: 404 });
      for (const t of targets) {
        await client.deleteRecord("notes", t.id, t.version);
      }
      return { ok: true, action: "purge", deleted: targets.map((t) => t.id) };
    }

    case "search": {
      const query = requirePositional(parsed, 0, "query").toLowerCase();
      const { pages } = await loadAll(client);
      const matches = pages
        .filter((p) => !p.data.trash)
        .filter((p) => p.data.title.toLowerCase().includes(query) || plainText(p.data.body).toLowerCase().includes(query))
        .map((p) => ({
          id: p.id,
          title: p.data.title,
          notebook: p.data.notebook,
          updated: p.data.updated,
          snippet: plainText(p.data.body).slice(0, 200),
        }));
      return { ok: true, query, count: matches.length, matches };
    }

    case "notebooks": {
      const action = parsed.positionals[0];
      const { notebooks, pages } = await loadAll(client);
      const liveNotebooks = notebooks.filter((n) => !n.data.trash);
      if (!action || action === "list") {
        return {
          ok: true,
          notebooks: liveNotebooks.map((n) => ({
            id: n.id,
            version: n.version,
            name: n.data.name,
            parent: n.data.parent ?? null,
            path: pathOf(liveNotebooks, n.id).map((x) => x.data.name).join("/"),
            created: n.data.created,
          })),
        };
      }
      if (action === "create") {
        const name = requirePositional(parsed, 1, "name");
        const parentRef = flag(parsed, "parent");
        const parent = parentRef ? resolveNotebookId(notebooks, parentRef) : null;
        const id = randomUUID();
        const data: Notebook = {
          type: "notebook",
          name,
          cover: 0,
          created: Date.now(),
          ...(parent ? { parent } : {}),
        };
        const written = await client.putRecord("notes", id, 0, data, "record");
        return { ok: true, action: "notebooks:create", notebook: { id, version: written.version, ...data } };
      }
      if (action === "move") {
        const id = requirePositional(parsed, 1, "id");
        const targetRef = requirePositional(parsed, 2, "parentId");
        const target = resolveNotebookId(notebooks, targetRef) || null;
        const entry = liveNotebooks.find((n) => n.id === id);
        if (!entry) throw new CliError("not_found", `Notebook not found: ${id}`, { status: 404 });
        if (!canMoveFolder(liveNotebooks, id, target)) {
          throw new CliError("invalid_move", "Cannot move a notebook into itself or one of its descendants.");
        }
        const next: Notebook = { ...entry.data, parent: target };
        const written = await client.putRecord("notes", id, entry.version, next, "record");
        return { ok: true, action: "notebooks:move", notebook: { id, version: written.version, ...next } };
      }
      if (action === "delete") {
        const id = requirePositional(parsed, 1, "id");
        const entry = liveNotebooks.find((n) => n.id === id);
        if (!entry) throw new CliError("not_found", `Notebook not found: ${id}`, { status: 404 });
        const { folderIds, pageIds } = subtree(liveNotebooks, pages.filter((p) => !p.data.trash), id);
        const group = randomUUID();
        const trash = { group, at: Date.now(), name: entry.data.name };
        for (const nb of liveNotebooks.filter((n) => folderIds.includes(n.id))) {
          await client.putRecord("notes", nb.id, nb.version, { ...nb.data, trash }, "trash");
        }
        for (const pg of pages.filter((p) => !p.data.trash && pageIds.includes(p.id))) {
          await client.putRecord("notes", pg.id, pg.version, { ...pg.data, trash }, "trash");
        }
        return { ok: true, action: "notebooks:delete", id, group, trashedCount: folderIds.length + pageIds.length };
      }
      throw new CliError("unknown_command", `Unknown notebooks action: ${action}`);
    }

    case "attach": {
      const pageId = requirePositional(parsed, 0, "pageId");
      const filePath = requirePositional(parsed, 1, "filePath");
      const { pages } = await loadAll(client);
      const entry = pages.find((p) => p.id === pageId);
      if (!entry) throw new CliError("not_found", `Note page not found: ${pageId}`, { status: 404 });

      const bytes = new Uint8Array(await readFile(filePath));
      const name = flag(parsed, "name") ?? basename(filePath);
      const mime = flag(parsed, "mime") ?? guessMime(name);
      const fileId = randomUUID();
      const now = Date.now();
      const info = await client.blobsInfo("notes");

      let fileRec: FileRec;
      if (info.enabled) {
        await client.uploadBlob("notes", fileId, bytes);
        fileRec = { type: "file", name, mime, size: bytes.length, data: "", ext: true, created: now };
      } else {
        if (bytes.length > MAX_INLINE_FILE_BYTES) {
          throw new CliError("file_too_large", `File exceeds inline limit (${MAX_INLINE_FILE_BYTES} bytes) and blob storage is disabled.`);
        }
        fileRec = { type: "file", name, mime, size: bytes.length, data: Buffer.from(bytes).toString("base64"), created: now };
      }
      await client.putRecord("notes", fileId, 0, fileRec, "file");

      const embed = `::file[${fileId}]`;
      const nextBody = entry.data.body ? `${entry.data.body}\n\n${embed}` : embed;
      const updated: Page = { ...entry.data, body: nextBody, updated: now };
      const written = await client.putRecord("notes", pageId, entry.version, updated, "record");
      return {
        ok: true,
        action: "attach",
        file: { id: fileId, name, mime, size: bytes.length },
        page: { id: pageId, version: written.version, title: updated.title },
      };
    }

    default:
      throw new CliError(
        "unknown_command",
        `Unknown notes subcommand: ${sub}. Expected list, get, create, update, trash, restore, purge, search, notebooks, attach.`,
      );
  }
}
