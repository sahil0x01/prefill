import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initSync } from "@ironcalc/wasm-xlsx";
import { changedSheets, snapshotSheets } from "./share-sheets.ts";
import type { Data, Item } from "./storage.ts";

initSync({ module: readFileSync(new URL("wasm_bg.wasm", import.meta.resolve("@ironcalc/wasm-xlsx"))) });

const sheet = (id: string, data: Partial<Data> = {}): Item => ({
  id,
  version: 1,
  source: "drive",
  data: { type: "sheets", name: id, created: 100, tabs: [{ name: "Costs", cells: { A1: "Item", B1: "Price", A2: "Pears", B2: "=2*3" } }], ...data },
});
const embed = (id: string) => ({ type: "sheetEmbed", attrs: { id } });
const doc = (...ids: string[]) => ({ type: "doc", content: [{ type: "paragraph" }, { type: "blockquote", content: ids.map(embed) }] });

test("a shared document carries the values its embedded sheets show, and nothing else of them", async () => {
  const budget = sheet("budget", {
    name: "Budget",
    tabs: [
      { name: "Costs", cells: { A1: "Item", B1: "Price", A2: "Pears", B2: "=Secret!A1*2", Z1: "outside" } },
      { name: "Secret", cells: { A1: "21" } },
    ],
  });
  const plan = sheet("plan", { name: "Plan" });
  const sheets = await snapshotSheets(doc("budget", "plan", "budget"), [budget, plan, sheet("unrelated")]);
  assert.deepEqual(Object.keys(sheets).sort(), ["budget", "plan"]);
  assert.deepEqual(sheets.budget, { name: "Budget", tab: "Costs", rows: [["Item", "Price"], ["Pears", "42"]], totalRows: 2 });
  assert.deepEqual(sheets.plan.rows, [["Item", "Price"], ["Pears", "6"]]);
  assert.doesNotMatch(JSON.stringify(sheets), /Secret|outside/);
});

test("a later snapshot has the values of the edited sheet", async () => {
  const edited = sheet("budget", { tabs: [{ name: "Costs", cells: { A1: "Item", A2: "Plums" } }] });
  assert.deepEqual((await snapshotSheets(doc("budget"), [sheet("budget")])).budget.rows[1], ["Pears", "6"]);
  assert.deepEqual((await snapshotSheets(doc("budget"), [edited])).budget.rows[1], ["Plums"]);
});

test("deleted, trashed and empty sheets do not stop the document from being shared", async () => {
  const sheets = await snapshotSheets(doc("gone", "trashed", "empty"), [sheet("trashed", { driveTrash: 200 }), sheet("empty", { name: "", tabs: undefined })]);
  assert.deepEqual(sheets, { empty: { name: "Untitled spreadsheet", tab: "", rows: [], totalRows: 0 } });
  assert.deepEqual(await snapshotSheets(undefined, [sheet("budget")]), {});
});

test("a sheet that cannot be read is reported by name, not left out", async () => {
  await assert.rejects(snapshotSheets(doc("budget"), [sheet("budget", { name: "Budget", ironcalc: "AAAA" })]), /Couldn't read the spreadsheet “Budget”/);
});

test("only embedded sheets edited or trashed after the last update count as changed", () => {
  const items = [
    sheet("before", { updated: 400 }),
    sheet("after", { name: "After", updated: 600 }),
    sheet("trashed", { name: "Trashed", updated: 300, driveTrash: 700 }),
    sheet("new", { name: "New", created: 800 }),
    sheet("unrelated", { updated: 900 }),
  ];
  assert.deepEqual(changedSheets(doc("before", "after", "trashed", "new", "gone"), items, 500), ["After", "Trashed", "New"]);
  assert.deepEqual(changedSheets(doc("before", "after"), items, 600), []);
  assert.deepEqual(changedSheets(undefined, items, 0), []);
});
