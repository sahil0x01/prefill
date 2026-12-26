import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { initSync, Model } from "@ironcalc/wasm-xlsx";
import { CliError, flag, hasFlag, parseCliArgs, readTextInput, requirePositional } from "../args.ts";
import { PrefillClient } from "../client.ts";
import { driveCategory, loadDriveItems, type DriveData } from "./drive.ts";

let ironCalcReady = false;

export function ensureIronCalc(): void {
  if (ironCalcReady) return;
  const req = createRequire(import.meta.url);
  const wasmPath = req.resolve("@ironcalc/wasm-xlsx/wasm_bg.wasm");
  const wasmBytes = readFileSync(wasmPath);
  initSync({ module: wasmBytes });
  ironCalcReady = true;
}

export function colNameToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0) - 64;
    if (code < 1 || code > 26) throw new CliError("invalid_cell", `Invalid column letters: ${letters}`);
    n = n * 26 + code;
  }
  return n;
}

export function colIndexToName(col1: number): string {
  let n = col1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function parseCellRef(ref: string): { row: number; col: number } {
  const m = /^([A-Za-z]{1,3})(\d+)$/.exec(ref.trim());
  if (!m) throw new CliError("invalid_cell", `Invalid A1 cell reference: ${ref}`);
  const col = colNameToIndex(m[1]);
  const row = Number(m[2]);
  if (row < 1 || row > 1_048_576 || col < 1 || col > 16_384) {
    throw new CliError("invalid_cell", `Cell reference out of bounds: ${ref}`);
  }
  return { row, col };
}

export function parseRangeRef(range: string): { r1: number; c1: number; r2: number; c2: number } {
  const parts = range.split(":");
  if (parts.length === 1) {
    const p = parseCellRef(parts[0]);
    return { r1: p.row, c1: p.col, r2: p.row, c2: p.col };
  }
  if (parts.length === 2) {
    const a = parseCellRef(parts[0]);
    const b = parseCellRef(parts[1]);
    return {
      r1: Math.min(a.row, b.row),
      c1: Math.min(a.col, b.col),
      r2: Math.max(a.row, b.row),
      c2: Math.max(a.col, b.col),
    };
  }
  throw new CliError("invalid_range", `Invalid cell range: ${range}`);
}

export function openWorkbookModel(data: Pick<DriveData, "ironcalc" | "tabs">): Model {
  ensureIronCalc();
  if (data.ironcalc !== undefined) {
    const bytes = new Uint8Array(Buffer.from(data.ironcalc, "base64"));
    return Model.fromBytes(bytes, "en");
  }
  const model = new Model("Workbook", "en", "UTC", "en");
  const tabs = data.tabs ?? [{ name: "Sheet1", cells: {} }];
  model.pauseEvaluation();
  tabs.forEach((tab, idx) => {
    if (idx > 0) model.newSheet();
    if (tab.name) model.renameSheet(idx, tab.name);
    for (const [addr, raw] of Object.entries(tab.cells ?? {})) {
      try {
        const { row, col } = parseCellRef(addr);
        model.setUserInput(idx, row, col, raw);
      } catch {
        // Skip invalid legacy address
      }
    }
  });
  model.resumeEvaluation();
  model.evaluate();
  const cleanBytes = model.toBytes();
  model.free();
  return Model.fromBytes(cleanBytes, "en");
}

export function saveWorkbookModel(model: Model): string {
  model.evaluate();
  return Buffer.from(model.toBytes()).toString("base64");
}

export function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"' && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && csv[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function workbookFromCsv(csv: string, sheetName = "Sheet1"): string {
  ensureIronCalc();
  const model = new Model("Workbook", "en", "UTC", "en");
  try {
    model.renameSheet(0, sheetName);
    const rows = parseCsvRows(csv);
    model.pauseEvaluation();
    rows.forEach((r, ri) => {
      r.forEach((val, ci) => {
        if (val !== "") model.setUserInput(0, ri + 1, ci + 1, val);
      });
    });
    model.resumeEvaluation();
    return saveWorkbookModel(model);
  } finally {
    model.free();
  }
}

function resolveSheetIndex(model: Model, ref: string | undefined): { index: number; name: string } {
  const props = model.getWorksheetsProperties();
  if (ref === undefined) {
    const index = model.getSelectedSheet();
    return { index, name: props[index]?.name ?? `Sheet${index + 1}` };
  }
  const asNum = Number(ref);
  if (Number.isInteger(asNum) && asNum >= 0 && asNum < props.length) {
    return { index: asNum, name: props[asNum].name };
  }
  const byName = props.findIndex((p) => p.name.toLowerCase() === ref.toLowerCase());
  if (byName !== -1) return { index: byName, name: props[byName].name };
  throw new CliError("not_found", `Worksheet not found: ${ref}. Available: ${props.map((p) => p.name).join(", ")}`);
}

export function readSheetData(model: Model, sheetIdx: number, rangeStr?: string, maxScanRows = 500) {
  let r1 = 1;
  let c1 = 1;
  let r2 = 0;
  let c2 = 0;

  if (rangeStr) {
    const bounds = parseRangeRef(rangeStr);
    ({ r1, c1, r2, c2 } = bounds);
  } else {
    for (let r = 1; r <= maxScanRows; r++) {
      const cols = model.getColumnsWithData(sheetIdx, r);
      if (cols.length > 0) {
        r2 = r;
        for (const c of cols) if (c > c2) c2 = c;
      }
    }
  }

  const cells: Record<string, string> = {};
  const rows: string[][] = [];
  if (r2 >= r1 && c2 >= c1) {
    for (let r = r1; r <= r2; r++) {
      const line: string[] = [];
      for (let c = c1; c <= c2; c++) {
        const val = model.getFormattedCellValue(sheetIdx, r, c);
        line.push(val);
        if (val !== "") {
          cells[`${colIndexToName(c)}${r}`] = val;
        }
      }
      rows.push(line);
    }
  }
  return { range: r2 >= r1 && c2 >= c1 ? `${colIndexToName(c1)}${r1}:${colIndexToName(c2)}${r2}` : null, rows, cells };
}

function escapeCsvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export async function runSheets(client: PrefillClient, argv: string[]): Promise<unknown> {
  const [sub = "list", ...rest] = argv;
  const parsed = parseCliArgs(rest, ["starred", "trash"]);

  switch (sub) {
    case "list": {
      let items = (await loadDriveItems(client, ["drive"])).filter((i) => i.data.type === "sheets");
      const showTrash = hasFlag(parsed, "trash");
      const parent = flag(parsed, "parent");
      const search = flag(parsed, "search")?.toLowerCase();

      items = items.filter((i) => (showTrash ? Boolean(i.data.driveTrash) : !i.data.driveTrash));
      if (parent !== undefined) items = items.filter((i) => (i.data.parent ?? "") === (parent === "/" ? "" : parent));
      if (hasFlag(parsed, "starred")) items = items.filter((i) => Boolean(i.data.star));
      if (search) items = items.filter((i) => i.data.name.toLowerCase().includes(search));

      return {
        ok: true,
        count: items.length,
        sheets: items.map((i) => ({
          id: i.id,
          version: i.version,
          name: i.data.name,
          parent: i.data.parent ?? "",
          star: Boolean(i.data.star),
          created: i.data.created,
          updated: i.data.updated ?? i.data.created,
        })),
      };
    }

    case "create": {
      const name = requirePositional(parsed, 0, "name");
      const parent = flag(parsed, "parent") ?? "";
      const fromCsv = flag(parsed, "from-csv");
      const fromXlsx = flag(parsed, "from-xlsx");

      let ironcalc: string;
      if (fromCsv) {
        const csv = await readFile(fromCsv, "utf8");
        ironcalc = workbookFromCsv(csv);
      } else if (fromXlsx) {
        ensureIronCalc();
        const bytes = new Uint8Array(await readFile(fromXlsx));
        const model = Model.fromXlsx(bytes, "Workbook", "en", "UTC", "en");
        try {
          ironcalc = saveWorkbookModel(model);
        } finally {
          model.free();
        }
      } else {
        ensureIronCalc();
        const model = new Model("Workbook", "en", "UTC", "en");
        try {
          ironcalc = saveWorkbookModel(model);
        } finally {
          model.free();
        }
      }

      const id = randomUUID();
      const now = Date.now();
      const data: DriveData = {
        type: "sheets",
        name,
        created: now,
        updated: now,
        ironcalc,
        ...(parent ? { parent } : {}),
      };
      const written = await client.putRecord("drive", id, 0, data, "record");
      return { ok: true, action: "create", sheet: { id, version: written.version, name } };
    }

    case "info": {
      const id = requirePositional(parsed, 0, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });
      const model = openWorkbookModel(rec.data);
      try {
        const props = model.getWorksheetsProperties();
        return {
          ok: true,
          id: rec.id,
          version: rec.version,
          name: rec.data.name,
          worksheets: props.map((p, index) => ({ index, name: p.name })),
        };
      } finally {
        model.free();
      }
    }

    case "read": {
      const id = requirePositional(parsed, 0, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });
      const model = openWorkbookModel(rec.data);
      try {
        model.evaluate();
        const sheet = resolveSheetIndex(model, flag(parsed, "sheet"));
        const data = readSheetData(model, sheet.index, flag(parsed, "range"));
        return {
          ok: true,
          id: rec.id,
          version: rec.version,
          name: rec.data.name,
          sheet: sheet.name,
          sheetIndex: sheet.index,
          ...data,
        };
      } finally {
        model.free();
      }
    }

    case "set": {
      const id = requirePositional(parsed, 0, "id");
      const cellRef = requirePositional(parsed, 1, "cell");
      const value = requirePositional(parsed, 2, "value");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });

      const { row, col } = parseCellRef(cellRef);
      const model = openWorkbookModel(rec.data);
      let computed: string;
      let ironcalc: string;
      let sheetName: string;
      try {
        const sheet = resolveSheetIndex(model, flag(parsed, "sheet"));
        sheetName = sheet.name;
        model.setUserInput(sheet.index, row, col, value);
        model.evaluate();
        computed = model.getFormattedCellValue(sheet.index, row, col);
        ironcalc = saveWorkbookModel(model);
      } finally {
        model.free();
      }

      const next: DriveData = { ...rec.data, tabs: undefined, ironcalc, updated: Date.now() };
      const written = await client.putRecord("drive", id, rec.version, next, driveCategory(next));
      return {
        ok: true,
        action: "set",
        id,
        version: written.version,
        sheet: sheetName,
        cell: `${colIndexToName(col)}${row}`,
        input: value,
        value: computed,
      };
    }

    case "set-range": {
      const id = requirePositional(parsed, 0, "id");
      const startCell = requirePositional(parsed, 1, "startCell");
      const rawValues = await readTextInput(flag(parsed, "values"));
      if (!rawValues) throw new CliError("missing_argument", "Provide --values '<json 2D array>' (or --values - for stdin).");
      let matrix: unknown;
      try {
        matrix = JSON.parse(rawValues);
      } catch {
        throw new CliError("invalid_json", "Flag --values must be a valid JSON 2D array, e.g. '[[\"Item\",\"Qty\"],[\"Apples\",3]]'.");
      }
      if (!Array.isArray(matrix) || !matrix.every((r) => Array.isArray(r))) {
        throw new CliError("invalid_argument", "Flag --values must be a JSON 2D array.");
      }

      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });
      const start = parseCellRef(startCell);
      const model = openWorkbookModel(rec.data);
      let ironcalc: string;
      let sheetName: string;
      let updatedCells = 0;
      try {
        const sheet = resolveSheetIndex(model, flag(parsed, "sheet"));
        sheetName = sheet.name;
        model.pauseEvaluation();
        for (let r = 0; r < matrix.length; r++) {
          const rowArr = matrix[r] as unknown[];
          for (let c = 0; c < rowArr.length; c++) {
            const cellVal = rowArr[c];
            if (cellVal !== null && cellVal !== undefined) {
              model.setUserInput(sheet.index, start.row + r, start.col + c, String(cellVal));
              updatedCells++;
            }
          }
        }
        model.resumeEvaluation();
        ironcalc = saveWorkbookModel(model);
      } finally {
        model.free();
      }

      const next: DriveData = { ...rec.data, tabs: undefined, ironcalc, updated: Date.now() };
      const written = await client.putRecord("drive", id, rec.version, next, driveCategory(next));
      return { ok: true, action: "set-range", id, version: written.version, sheet: sheetName, startCell, updatedCells };
    }

    case "sheet": {
      const action = requirePositional(parsed, 0, "add|rename");
      const id = requirePositional(parsed, 1, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });

      const model = openWorkbookModel(rec.data);
      let ironcalc: string;
      let worksheets: { index: number; name: string }[];
      try {
        if (action === "add") {
          const name = requirePositional(parsed, 2, "name");
          model.newSheet();
          const idx = model.getWorksheetsProperties().length - 1;
          model.renameSheet(idx, name);
        } else if (action === "rename") {
          const ref = requirePositional(parsed, 2, "sheet");
          const newName = requirePositional(parsed, 3, "newName");
          const target = resolveSheetIndex(model, ref);
          model.renameSheet(target.index, newName);
        } else {
          throw new CliError("unknown_command", `Unknown sheet action: ${action}. Expected add or rename.`);
        }
        ironcalc = saveWorkbookModel(model);
        worksheets = model.getWorksheetsProperties().map((p, index) => ({ index, name: p.name }));
      } finally {
        model.free();
      }

      const next: DriveData = { ...rec.data, tabs: undefined, ironcalc, updated: Date.now() };
      const written = await client.putRecord("drive", id, rec.version, next, driveCategory(next));
      return { ok: true, action: `sheet:${action}`, id, version: written.version, worksheets };
    }

    case "export": {
      const id = requirePositional(parsed, 0, "id");
      const outPath = requirePositional(parsed, 1, "outPath");
      const format = (flag(parsed, "format") ?? (outPath.endsWith(".xlsx") ? "xlsx" : outPath.endsWith(".json") ? "json" : "csv")).toLowerCase();
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });

      const model = openWorkbookModel(rec.data);
      try {
        model.evaluate();
        if (format === "xlsx") {
          const bytes = model.toXlsx();
          await writeFile(outPath, bytes);
          return { ok: true, action: "export", id, format: "xlsx", bytes: bytes.length, outPath };
        }
        const sheet = resolveSheetIndex(model, flag(parsed, "sheet"));
        const data = readSheetData(model, sheet.index, flag(parsed, "range"));
        if (format === "json") {
          const text = JSON.stringify({ name: rec.data.name, sheet: sheet.name, ...data }, null, 2) + "\n";
          await writeFile(outPath, text, "utf8");
          return { ok: true, action: "export", id, format: "json", bytes: Buffer.byteLength(text, "utf8"), outPath };
        }
        if (format === "csv") {
          const csv = data.rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n") + "\n";
          await writeFile(outPath, csv, "utf8");
          return { ok: true, action: "export", id, format: "csv", bytes: Buffer.byteLength(csv, "utf8"), outPath };
        }
        throw new CliError("invalid_argument", `Unsupported export format: ${format}. Expected csv, xlsx, or json.`);
      } finally {
        model.free();
      }
    }

    case "trash": {
      const id = requirePositional(parsed, 0, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });
      const written = await client.putRecord("drive", id, rec.version, { ...rec.data, driveTrash: Date.now() }, "trash");
      return { ok: true, action: "trash", id, version: written.version };
    }

    case "delete": {
      const id = requirePositional(parsed, 0, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec || rec.data.type !== "sheets") throw new CliError("not_found", `Spreadsheet not found: ${id}`, { status: 404 });
      await client.deleteRecord("drive", id, rec.version);
      return { ok: true, action: "delete", id };
    }

    default:
      throw new CliError(
        "unknown_command",
        `Unknown sheets subcommand: ${sub}. Expected list, create, info, read, set, set-range, sheet, export, trash, delete.`,
      );
  }
}
