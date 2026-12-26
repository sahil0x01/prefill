import assert from "node:assert/strict";
import { test } from "node:test";
import { handleReaderKeydown, type ReaderKeyEvent, type ReaderShortcutContext } from "./shortcuts.ts";

function makeEvent(
  key: string,
  mods: Partial<Pick<ReaderKeyEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">> = {},
  editable = false,
) {
  let defaultPrevented = false;
  const event: ReaderKeyEvent = {
    key,
    ctrlKey: !!mods.ctrlKey,
    metaKey: !!mods.metaKey,
    altKey: !!mods.altKey,
    shiftKey: !!mods.shiftKey,
    target: editable ? { closest: () => ({}) } : { closest: () => null },
    preventDefault() {
      defaultPrevented = true;
    },
  };
  return {
    event,
    get defaultPrevented() {
      return defaultPrevented;
    },
  };
}

function makeHarness(overrides: Partial<ReaderShortcutContext> = {}) {
  const marks: Array<{ kind: "Highlight"; withNote: boolean }> = [];
  const actions: string[] = [];
  const ctx: ReaderShortcutContext = {
    tool: "Read",
    hasGrouped: false,
    hasSelection: true,
    rtl: false,
    total: 10,
    close: () => actions.push("close"),
    nudgeGroup: (dx, dy) => actions.push(`nudge:${dx},${dy}`),
    showChrome: () => actions.push("chrome"),
    openFind: () => actions.push("find"),
    annotate: (withNote = false) => marks.push({ kind: "Highlight", withNote }),
    changeHistory: (redo) => actions.push(redo ? "redo" : "undo"),
    go: (page) => actions.push(`go:${page}`),
    turn: (dir) => actions.push(`turn:${dir}`),
    ...overrides,
  };
  return { ctx, marks, actions };
}

test("unmodified H and N annotate selected text and cancel the key event", () => {
  const { ctx, marks } = makeHarness();

  const h = makeEvent("h");
  handleReaderKeydown(h.event, ctx);
  assert.equal(h.defaultPrevented, true);

  const n = makeEvent("n");
  handleReaderKeydown(n.event, ctx);
  assert.equal(n.defaultPrevented, true);

  assert.deepEqual(marks, [
    { kind: "Highlight", withNote: false },
    { kind: "Highlight", withNote: true },
  ]);
});

test("modified H and N combinations do not annotate or prevent default browser shortcuts", () => {
  const modifiers = [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { shiftKey: true },
  ];

  for (const key of ["h", "H", "n", "N"]) {
    for (const mods of modifiers) {
      const { ctx, marks } = makeHarness();
      const dispatched = makeEvent(key, mods);
      handleReaderKeydown(dispatched.event, ctx);
      assert.equal(marks.length, 0);
      assert.equal(dispatched.defaultPrevented, false);
    }
  }
});

test("Find, Undo, Redo keep working and editable inputs never trigger annotations", () => {
  const { ctx, marks, actions } = makeHarness();

  const find = makeEvent("f", { ctrlKey: true });
  handleReaderKeydown(find.event, ctx);
  assert.equal(find.defaultPrevented, true);

  const undo = makeEvent("z", { metaKey: true });
  handleReaderKeydown(undo.event, ctx);
  assert.equal(undo.defaultPrevented, true);

  const redo = makeEvent("Z", { ctrlKey: true, shiftKey: true });
  handleReaderKeydown(redo.event, ctx);
  assert.equal(redo.defaultPrevented, true);

  const typingH = makeEvent("h", {}, true);
  handleReaderKeydown(typingH.event, ctx);
  assert.equal(typingH.defaultPrevented, false);

  const typingN = makeEvent("n", {}, true);
  handleReaderKeydown(typingN.event, ctx);
  assert.equal(typingN.defaultPrevented, false);

  assert.deepEqual(actions, ["find", "undo", "redo"]);
  assert.deepEqual(marks, []);
});

test("Escape still closes from editable inputs and H/N do nothing without a selection", () => {
  const { ctx, marks, actions } = makeHarness({ hasSelection: false });

  const esc = makeEvent("Escape", {}, true);
  handleReaderKeydown(esc.event, ctx);
  assert.equal(esc.defaultPrevented, false);
  assert.deepEqual(actions, ["close"]);

  for (const key of ["h", "n"]) {
    const dispatched = makeEvent(key);
    handleReaderKeydown(dispatched.event, ctx);
    assert.equal(dispatched.defaultPrevented, false);
  }
  assert.deepEqual(marks, []);
});
