import type { JSONContent } from "@tiptap/react";
import { sheetPreviewCols, sheetPreviewRows, sheetRows } from "./docs-context.ts";
import { embedIds } from "./docs-embeds.ts";
import type { Item } from "./storage";

/** The part of an embedded spreadsheet that its document shows: formatted values, never formulas or other tabs. */
export type SharedSheet = { name: string; tab: string; rows: string[][]; totalRows: number };

function embeddedSheets(doc: JSONContent | undefined, items: Item[]): Item[] {
  const ids = new Set(doc ? embedIds(doc, "sheetEmbed") : []);
  return items.filter((i) => ids.has(i.id) && i.data.type === "sheets");
}

/** Copy the embedded spreadsheets of a document for its shared view. Trashed and deleted ones are left out. */
export async function snapshotSheets(doc: JSONContent | undefined, items: Item[]): Promise<Record<string, SharedSheet>> {
  const out: Record<string, SharedSheet> = {};
  for (const { id, data } of embeddedSheets(doc, items)) {
    if (data.driveTrash) continue;
    const name = data.name || "Untitled spreadsheet";
    if (!data.ironcalc && !data.tabs?.length) {
      out[id] = { name, tab: "", rows: [], totalRows: 0 };
      continue;
    }
    const { workbookPreview } = await import("./workbook.ts");
    const preview = await workbookPreview({ ironcalc: data.ironcalc, tabs: data.tabs }, sheetPreviewRows, sheetPreviewCols).catch(() => {
      throw new Error(`Couldn't read the spreadsheet “${name}” in this document. Open it in Sheets, or remove it from the document, and try again.`);
    });
    out[id] = { name, tab: preview.sheet, rows: sheetRows(preview.rows), totalRows: preview.totalRows };
  }
  return out;
}

/** Names of the embedded spreadsheets that were edited or trashed after the shared view was last published. */
export function changedSheets(doc: JSONContent | undefined, items: Item[], publishedAt: number): string[] {
  return embeddedSheets(doc, items)
    .filter(({ data }) => Math.max(data.updated ?? data.created, data.driveTrash ?? 0) > publishedAt)
    .map(({ data }) => data.name || "Untitled spreadsheet");
}
