import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { boolFlag, flag, flagAll, numFlag, parseCliArgs } from "../args.ts";
import { clearStoredSession, loadStoredSession, saveStoredSession } from "../config.ts";
import { parseEpubHeadless, readingRecordId } from "../products/books.ts";
import { docToMarkdown, docToPlainText, extractEmbedLinks, markdownToDoc } from "../products/docs.ts";
import { colIndexToName, openWorkbookModel, parseCellRef, parseRangeRef, readSheetData, saveWorkbookModel, workbookFromCsv } from "../products/sheets.ts";
import { CLI_SCHEMA } from "../schema.ts";

test("parseCliArgs handles positionals, repeated flags, --key=value, and booleans", () => {
  const parsed = parseCliArgs(
    ["create", "Ship release", "--tag", "launch", "--tag=p0", "--priority", "3", "--quick", "--json"],
    ["quick"],
  );
  assert.deepEqual(parsed.positionals, ["create", "Ship release"]);
  assert.deepEqual(flagAll(parsed, "tag"), ["launch", "p0"]);
  assert.equal(numFlag(parsed, "priority"), 3);
  assert.equal(boolFlag(parsed, "quick"), true);
  assert.equal(boolFlag(parsed, "json"), true);
  assert.equal(flag(parsed, "missing"), undefined);
});

test("session persistence writes 0600 file and respects PREFILL_SESSION_FILE", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prefill-cli-cfg-"));
  const prev = process.env.PREFILL_SESSION_FILE;
  process.env.PREFILL_SESSION_FILE = join(dir, "session.json");
  try {
    const path = await saveStoredSession({
      baseUrl: "http://127.0.0.1:19405/",
      email: "agent@prefill.test",
      userId: "user-1",
      sessionCookie: "tok123",
      accountKey: "key123",
      savedAt: new Date().toISOString(),
    });
    const st = await stat(path);
    assert.equal(st.mode & 0o777, 0o600);
    const loaded = await loadStoredSession();
    assert.equal(loaded?.baseUrl, "http://127.0.0.1:19405");
    assert.equal(loaded?.sessionCookie, "tok123");
    assert.equal(loaded?.accountKey, "key123");
    await clearStoredSession();
    assert.equal(await loadStoredSession(), null);
  } finally {
    if (prev === undefined) delete process.env.PREFILL_SESSION_FILE;
    else process.env.PREFILL_SESSION_FILE = prev;
    await rm(dir, { recursive: true, force: true });
  }
});

test("Docs Markdown <-> TipTap JSON round-trip preserves headings, lists, and custom embeds", () => {
  const attId = "11111111-1111-4111-8111-111111111111";
  const sheetId = "22222222-2222-4222-8222-222222222222";
  const md = [
    "# Launch Plan",
    "",
    "Ship **headlessly** with *zero* drift.",
    "",
    `::attachment[${attId}]`,
    "",
    `::sheet[${sheetId}]`,
  ].join("\n");

  const doc = markdownToDoc(md);
  const links = extractEmbedLinks(doc);
  assert.deepEqual(links.sort(), [attId, sheetId]);

  const roundTrip = docToMarkdown({ document: doc });
  assert.match(roundTrip, /# Launch Plan/);
  assert.match(roundTrip, /\*\*headlessly\*\*/);
  assert.match(roundTrip, new RegExp(`::attachment\\[${attId}\\]`));
  assert.match(roundTrip, new RegExp(`::sheet\\[${sheetId}\\]`));

  const plain = docToPlainText(doc);
  assert.match(plain, /Launch Plan/);
  assert.match(plain, /headlessly/);
});

test("Sheets IronCalc WASM evaluates formulas, parses ranges, and imports CSV in Node", () => {
  assert.deepEqual(parseCellRef("B12"), { row: 12, col: 2 });
  assert.equal(colIndexToName(28), "AB");
  assert.deepEqual(parseRangeRef("B3:A1"), { r1: 1, c1: 1, r2: 3, c2: 2 });

  const b64 = workbookFromCsv("Item,Amount\nHosting,20\nDomain,15\nTotal,=SUM(B2:B3)\n");
  const model = openWorkbookModel({ ironcalc: b64 });
  try {
    model.evaluate();
    const data = readSheetData(model, 0);
    assert.equal(data.cells["A1"], "Item");
    assert.equal(data.cells["B2"], "20");
    assert.equal(data.cells["B3"], "15");
    assert.equal(data.cells["B4"], "35");

    // Mutate and re-evaluate
    model.setUserInput(0, 3, 2, "25");
    const nextB64 = saveWorkbookModel(model);
    const model2 = openWorkbookModel({ ironcalc: nextB64 });
    try {
      const data2 = readSheetData(model2, 0);
      assert.equal(data2.cells["B4"], "45");
    } finally {
      model2.free();
    }
  } finally {
    model.free();
  }
});

test("Books deterministic readingRecordId and headless EPUB parser", () => {
  const id1 = readingRecordId("drive/11111111-1111-4111-8111-111111111111");
  const id2 = readingRecordId("drive/11111111-1111-4111-8111-111111111111");
  assert.equal(id1, id2);
  assert.match(id1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

  const epubBytes = zipSync({
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
    ),
    "OEBPS/content.opf": strToU8(
      `<package><metadata><dc:title>Headless Agents</dc:title><dc:creator>Prefill Team</dc:creator></metadata>` +
        `<manifest><item id="ch1" href="ch1.xhtml"/></manifest><spine><itemref idref="ch1"/></spine></package>`,
    ),
    "OEBPS/ch1.xhtml": strToU8(
      `<html><body><h1>Chapter 1</h1><p>Zero-knowledge encryption works everywhere.</p></body></html>`,
    ),
  });

  const parsed = parseEpubHeadless(epubBytes);
  assert.equal(parsed.title, "Headless Agents");
  assert.equal(parsed.author, "Prefill Team");
  assert.equal(parsed.chapters.length, 1);
  assert.equal(parsed.chapters[0].title, "Chapter 1");
  assert.match(parsed.chapters[0].text, /Zero-knowledge encryption works everywhere/);
});

test("CLI_SCHEMA covers auth and all 7 Prefill products", () => {
  const products = Object.keys(CLI_SCHEMA.products).sort();
  assert.deepEqual(products, ["auth", "books", "docs", "drive", "journal", "notes", "sheets", "tasks"]);
});
