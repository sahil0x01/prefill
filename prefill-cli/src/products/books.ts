import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { posix as posixPath } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import {
  bookKey,
  initial,
  tags as parseTags,
  type Mark,
  type Reading,
} from "../../../prefill-notes/apps/notes-web/src/suite/books/model.ts";
import { buildNotebookExport, type NotebookExportRow } from "../../../prefill-notes/apps/notes-web/src/suite/books/notebook-export.ts";
import { boolFlag, CliError, flag, numFlag, parseCliArgs, readTextInput, requirePositional } from "../args.ts";
import { PrefillClient } from "../client.ts";
import { downloadDriveItemBytes, loadDriveItems, uploadDriveFile, type DriveItem } from "./drive.ts";

/** Deterministic reading record UUID matching `prefill-notes/apps/notes-web/src/suite/books/library.ts`. */
export function readingRecordId(fileKey: string): string {
  const hex = createHash("sha256").update(`books/${fileKey}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function isBookItem(item: DriveItem): boolean {
  if (item.data.type !== "file" || item.data.driveTrash) return false;
  const name = item.data.name.toLowerCase();
  const mime = (item.data.mime ?? "").toLowerCase();
  return name.endsWith(".epub") || name.endsWith(".pdf") || mime === "application/epub+zip" || mime === "application/pdf";
}

function defaultTitle(filename: string): string {
  return filename.replace(/\.(epub|pdf)$/i, "");
}

type BookEntry = {
  fileKey: string;
  readingId: string;
  item: DriveItem;
  reading: Reading;
  readingVersion: number;
};

async function loadLibrary(client: PrefillClient): Promise<BookEntry[]> {
  const [driveRows, allItems] = await Promise.all([
    client.listRecords<Record<string, unknown>>("drive"),
    loadDriveItems(client, ["drive", "notes", "journal", "tasks"]),
  ]);
  const readingsByFile = new Map<string, { id: string; version: number; data: Reading }>();
  for (const r of driveRows) {
    if (r.data.type === "reading" && typeof r.data.file === "string") {
      readingsByFile.set(r.data.file, { id: r.id, version: r.version, data: r.data as unknown as Reading });
    }
  }
  const books = allItems.filter(isBookItem);
  return books.map((item) => {
    const key = bookKey(item);
    const existing = readingsByFile.get(key);
    return {
      fileKey: key,
      readingId: existing?.id ?? readingRecordId(key),
      item,
      reading: existing?.data ?? initial(key),
      readingVersion: existing?.version ?? 0,
    };
  });
}

function resolveBook(library: BookEntry[], ref: string): BookEntry {
  const found =
    library.find((b) => b.item.id === ref || b.fileKey === ref || b.readingId === ref) ??
    library.find((b) => (b.reading.title ?? defaultTitle(b.item.data.name)).toLowerCase() === ref.toLowerCase());
  if (!found) throw new CliError("not_found", `Book not found: ${ref}`, { status: 404 });
  return found;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type ParsedEpub = {
  title: string;
  author: string;
  chapters: { index: number; href: string; title: string; text: string }[];
};

/** Pure-Node EPUB extractor using fflate (no browser DOM required). */
export function parseEpubHeadless(bytes: Uint8Array): ParsedEpub {
  const zip = unzipSync(bytes);
  const readEntry = (p: string): string | null => {
    const clean = p.replace(/^\/+/, "");
    const raw = zip[clean] ?? zip[decodeURIComponent(clean)];
    return raw ? strFromU8(raw) : null;
  };

  const container = readEntry("META-INF/container.xml") ?? "";
  const opfMatch = container.match(/full-path=["']([^"']+)["']/i);
  const opfPath = opfMatch?.[1] ?? Object.keys(zip).find((k) => k.endsWith(".opf")) ?? "";
  const opfXml = opfPath ? readEntry(opfPath) ?? "" : "";
  const opfDir = opfPath.includes("/") ? posixPath.dirname(opfPath) : "";

  const title = stripHtml(opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i)?.[1] ?? "");
  const author = stripHtml(opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i)?.[1] ?? "");

  const manifest = new Map<string, string>();
  for (const m of opfXml.matchAll(/<item\s+([^>]+?)\/?>/gi)) {
    const attrs = m[1];
    const id = attrs.match(/\bid=["']([^"']+)["']/i)?.[1];
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (id && href) manifest.set(id, href);
  }

  const spineIds: string[] = [];
  for (const m of opfXml.matchAll(/<itemref\s+([^>]+?)\/?>/gi)) {
    const idref = m[1].match(/\bidref=["']([^"']+)["']/i)?.[1];
    if (idref) spineIds.push(idref);
  }

  const chapters: ParsedEpub["chapters"] = [];
  spineIds.forEach((idref, index) => {
    const href = manifest.get(idref);
    if (!href) return;
    const full = opfDir ? posixPath.normalize(`${opfDir}/${href}`) : href;
    const html = readEntry(full);
    if (!html) return;
    const heading = stripHtml(html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] ?? "") || `Section ${index + 1}`;
    chapters.push({ index, href: full, title: heading, text: stripHtml(html) });
  });

  return { title, author, chapters };
}

async function parsePdfHeadless(bytes: Uint8Array, pageIndex?: number) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes, useWorkerFetch: false, verbosity: 0 });
  const doc = await task.promise;
  try {
    const total = doc.numPages;
    if (pageIndex !== undefined) {
      const pageNum = pageIndex + 1;
      if (pageNum < 1 || pageNum > total) {
        throw new CliError("invalid_page", `Page ${pageIndex} out of range (0..${total - 1}).`);
      }
      const page = await doc.getPage(pageNum);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((it) => ("str" in it ? (it as { str: string }).str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      return { total, page: pageIndex, text };
    }
    return { total, page: null, text: null };
  } finally {
    await task.destroy();
  }
}

function summarizeBook(b: BookEntry) {
  const activeMarks = b.reading.marks.filter((m) => !m.deleted);
  return {
    id: b.item.id,
    fileKey: b.fileKey,
    readingId: b.readingId,
    title: b.reading.title || defaultTitle(b.item.data.name),
    author: b.reading.author ?? null,
    format: b.item.data.name.toLowerCase().endsWith(".epub") ? "epub" : "pdf",
    page: b.reading.page,
    total: b.reading.total,
    offset: b.reading.offset,
    finished: Boolean(b.reading.finished),
    hidden: Boolean(b.reading.hidden),
    collections: parseTags(b.reading.collections),
    marksCount: activeMarks.length,
    opened: b.reading.opened,
  };
}

export async function runBooks(client: PrefillClient, argv: string[]): Promise<unknown> {
  const [sub = "list", ...rest] = argv;
  const parsed = parseCliArgs(rest, ["toc", "hidden", "finished", "include-notes"]);

  switch (sub) {
    case "list": {
      let library = await loadLibrary(client);
      const collection = flag(parsed, "collection")?.toLowerCase();
      const finished = boolFlag(parsed, "finished");
      const includeHidden = boolFlag(parsed, "hidden") ?? false;
      const search = flag(parsed, "search")?.toLowerCase();

      if (!includeHidden) library = library.filter((b) => !b.reading.hidden);
      if (collection) library = library.filter((b) => parseTags(b.reading.collections).some((c) => c.toLowerCase() === collection));
      if (finished !== undefined) library = library.filter((b) => Boolean(b.reading.finished) === finished);
      if (search) {
        library = library.filter((b) => {
          const title = (b.reading.title || defaultTitle(b.item.data.name)).toLowerCase();
          const author = (b.reading.author ?? "").toLowerCase();
          return title.includes(search) || author.includes(search);
        });
      }

      return { ok: true, count: library.length, books: library.map(summarizeBook) };
    }

    case "get": {
      const ref = requirePositional(parsed, 0, "idOrFileKey");
      const library = await loadLibrary(client);
      const book = resolveBook(library, ref);
      return {
        ok: true,
        book: summarizeBook(book),
        marks: book.reading.marks.filter((m) => !m.deleted),
      };
    }

    case "add": {
      const filePath = requirePositional(parsed, 0, "filePath");
      const uploaded = await uploadDriveFile(client, filePath, { name: flag(parsed, "name") });
      const key = bookKey(uploaded);
      const readingId = readingRecordId(key);
      const title = flag(parsed, "title") ?? defaultTitle(uploaded.data.name);
      const author = flag(parsed, "author");
      const collections = flag(parsed, "collections");

      const reading: Reading = {
        ...initial(key),
        title,
        ...(author ? { author } : {}),
        ...(collections ? { collections } : {}),
        opened: Date.now(),
      };
      const written = await client.putRecord("drive", readingId, 0, reading, "record");
      return {
        ok: true,
        action: "add",
        book: summarizeBook({ fileKey: key, readingId, item: uploaded, reading, readingVersion: written.version }),
      };
    }

    case "read": {
      const ref = requirePositional(parsed, 0, "idOrFileKey");
      const library = await loadLibrary(client);
      const book = resolveBook(library, ref);
      const bytes = await downloadDriveItemBytes(client, book.item);
      const isEpub = book.item.data.name.toLowerCase().endsWith(".epub") || book.item.data.mime === "application/epub+zip";
      const pageArg = numFlag(parsed, "page");

      if (isEpub) {
        const epub = parseEpubHeadless(bytes);
        if (boolFlag(parsed, "toc") || pageArg === undefined) {
          return {
            ok: true,
            book: summarizeBook(book),
            format: "epub",
            totalChapters: epub.chapters.length,
            toc: epub.chapters.map((c) => ({ index: c.index, title: c.title, href: c.href, chars: c.text.length })),
          };
        }
        const chapter = epub.chapters[pageArg];
        if (!chapter) {
          throw new CliError("invalid_page", `Chapter ${pageArg} out of range (0..${epub.chapters.length - 1}).`);
        }
        return {
          ok: true,
          book: summarizeBook(book),
          format: "epub",
          chapter: { index: chapter.index, title: chapter.title, text: chapter.text },
        };
      }

      const pdf = await parsePdfHeadless(bytes, pageArg ?? 0);
      return {
        ok: true,
        book: summarizeBook(book),
        format: "pdf",
        totalPages: pdf.total,
        page: pdf.page,
        text: pdf.text,
      };
    }

    case "progress": {
      const ref = requirePositional(parsed, 0, "idOrFileKey");
      const library = await loadLibrary(client);
      const book = resolveBook(library, ref);
      const page = numFlag(parsed, "page");
      const offset = numFlag(parsed, "offset");
      const total = numFlag(parsed, "total");
      const finished = boolFlag(parsed, "finished");

      const next: Reading = {
        ...book.reading,
        ...(page !== undefined ? { page } : {}),
        ...(offset !== undefined ? { offset } : {}),
        ...(total !== undefined ? { total } : {}),
        ...(finished !== undefined ? { finished } : {}),
        opened: Date.now(),
      };
      const written = await client.putRecord("drive", book.readingId, book.readingVersion, next, "record");
      return {
        ok: true,
        action: "progress",
        book: summarizeBook({ ...book, reading: next, readingVersion: written.version }),
      };
    }

    case "update": {
      const ref = requirePositional(parsed, 0, "idOrFileKey");
      const library = await loadLibrary(client);
      const book = resolveBook(library, ref);
      const title = flag(parsed, "title");
      const author = flag(parsed, "author");
      const collections = flag(parsed, "collections");
      const hidden = boolFlag(parsed, "hidden");

      const next: Reading = {
        ...book.reading,
        ...(title !== undefined ? { title } : {}),
        ...(author !== undefined ? { author } : {}),
        ...(collections !== undefined ? { collections } : {}),
        ...(hidden !== undefined ? { hidden } : {}),
      };
      const written = await client.putRecord("drive", book.readingId, book.readingVersion, next, "record");
      return {
        ok: true,
        action: "update",
        book: summarizeBook({ ...book, reading: next, readingVersion: written.version }),
      };
    }

    case "marks": {
      const action = requirePositional(parsed, 0, "list|add|update|delete");
      const ref = requirePositional(parsed, 1, "idOrFileKey");
      const library = await loadLibrary(client);
      const book = resolveBook(library, ref);

      if (action === "list") {
        let marks = book.reading.marks.filter((m) => !m.deleted);
        const kind = flag(parsed, "kind")?.toLowerCase();
        const tag = flag(parsed, "tag")?.toLowerCase();
        if (kind) marks = marks.filter((m) => m.kind.toLowerCase() === kind);
        if (tag) marks = marks.filter((m) => parseTags(m.tags).some((t) => t.toLowerCase() === tag));
        return { ok: true, book: summarizeBook(book), count: marks.length, marks };
      }

      if (action === "add") {
        const page = numFlag(parsed, "page") ?? book.reading.page ?? 0;
        const kind = flag(parsed, "kind") ?? "Note";
        const color = flag(parsed, "color") ?? "#ffe066";
        const quote = await readTextInput(flag(parsed, "quote"));
        const note = await readTextInput(flag(parsed, "note"));
        const tags = flag(parsed, "tags");
        const mark: Mark = {
          id: randomUUID(),
          page,
          kind,
          color,
          updated: Date.now(),
          ...(quote ? { quote } : {}),
          ...(note ? { note } : {}),
          ...(tags ? { tags } : {}),
        };
        const next: Reading = { ...book.reading, marks: [...book.reading.marks, mark], opened: Date.now() };
        const written = await client.putRecord("drive", book.readingId, book.readingVersion, next, "record");
        return { ok: true, action: "marks:add", version: written.version, mark };
      }

      if (action === "update") {
        const markId = requirePositional(parsed, 2, "markId");
        const existing = book.reading.marks.find((m) => m.id === markId && !m.deleted);
        if (!existing) throw new CliError("not_found", `Mark not found: ${markId}`, { status: 404 });
        const quote = await readTextInput(flag(parsed, "quote"));
        const note = await readTextInput(flag(parsed, "note"));
        const color = flag(parsed, "color");
        const tags = flag(parsed, "tags");
        const updatedMark: Mark = {
          ...existing,
          ...(quote !== undefined ? { quote } : {}),
          ...(note !== undefined ? { note } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(tags !== undefined ? { tags } : {}),
          updated: Date.now(),
        };
        const next: Reading = {
          ...book.reading,
          marks: book.reading.marks.map((m) => (m.id === markId ? updatedMark : m)),
        };
        const written = await client.putRecord("drive", book.readingId, book.readingVersion, next, "record");
        return { ok: true, action: "marks:update", version: written.version, mark: updatedMark };
      }

      if (action === "delete") {
        const markId = requirePositional(parsed, 2, "markId");
        const existing = book.reading.marks.find((m) => m.id === markId && !m.deleted);
        if (!existing) throw new CliError("not_found", `Mark not found: ${markId}`, { status: 404 });
        const next: Reading = {
          ...book.reading,
          marks: book.reading.marks.map((m) => (m.id === markId ? { ...m, deleted: true, updated: Date.now() } : m)),
        };
        const written = await client.putRecord("drive", book.readingId, book.readingVersion, next, "record");
        return { ok: true, action: "marks:delete", version: written.version, markId };
      }

      throw new CliError("unknown_command", `Unknown marks action: ${action}. Expected list, add, update, delete.`);
    }

    case "export-notes": {
      const ref = requirePositional(parsed, 0, "idOrFileKey");
      const format = (flag(parsed, "format") ?? "md").toLowerCase();
      const outPath = flag(parsed, "out");
      const library = await loadLibrary(client);
      const book = resolveBook(library, ref);
      const bookName = book.reading.title || defaultTitle(book.item.data.name);
      const chosen = book.reading.marks.filter((m) => !m.deleted);
      const rows: NotebookExportRow[] = chosen.map((m) => ({ m, bookKey: book.fileKey, name: bookName }));
      const exported = buildNotebookExport(rows, [], {
        json: format === "json",
        includeNotes: true,
        origin: client.baseUrl,
      });
      const text = exported?.text ?? (format === "json" ? "[]" : "");
      if (outPath) {
        await writeFile(outPath, text, "utf8");
        return { ok: true, action: "export-notes", format, outPath, count: exported?.count ?? 0, bytes: Buffer.byteLength(text, "utf8") };
      }
      return { ok: true, format, count: exported?.count ?? 0, content: text };
    }

    default:
      throw new CliError(
        "unknown_command",
        `Unknown books subcommand: ${sub}. Expected list, get, add, read, progress, update, marks, export-notes.`,
      );
  }
}
