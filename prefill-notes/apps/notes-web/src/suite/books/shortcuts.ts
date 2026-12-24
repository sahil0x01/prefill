export interface ReaderKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | { closest?: (selector: string) => unknown } | null;
  preventDefault(): void;
}

export interface ReaderShortcutContext {
  tool: string;
  hasGrouped: boolean;
  hasSelection: boolean;
  rtl: boolean;
  total: number;
  close(): void;
  nudgeGroup(dx: number, dy: number): void;
  showChrome(): void;
  openFind(): void;
  annotate(withNote?: boolean): void;
  changeHistory(redo: boolean): void;
  go(page: number): void;
  turn(dir: number): void;
}

const EDITABLE_SELECTOR = "input,textarea,select,[contenteditable]";

export function handleReaderKeydown(e: ReaderKeyEvent, ctx: ReaderShortcutContext): void {
  if (e.key === "Escape") {
    ctx.close();
    return;
  }
  const target = e.target as { closest?: (selector: string) => unknown } | null;
  if (target?.closest?.(EDITABLE_SELECTOR)) return;
  if (ctx.tool === "Lasso" && ctx.hasGrouped && e.key.startsWith("Arrow")) {
    e.preventDefault();
    ctx.nudgeGroup(
      e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0,
      e.key === "ArrowDown" ? 5 : e.key === "ArrowUp" ? -5 : 0,
    );
    return;
  }
  if (e.key === "Tab") ctx.showChrome();
  if ((e.metaKey || e.ctrlKey) && e.key === "f") {
    e.preventDefault();
    ctx.openFind();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    ctx.changeHistory(e.shiftKey);
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  if (ctx.hasSelection && e.key.toLowerCase() === "n") {
    e.preventDefault();
    ctx.annotate(true);
    return;
  }
  if (ctx.hasSelection && e.key.toLowerCase() === "h") {
    e.preventDefault();
    ctx.annotate(false);
    return;
  }
  if (e.key === "Home" || e.key === "End") {
    e.preventDefault();
    ctx.go(e.key === "Home" ? 0 : ctx.total - 1);
    return;
  }
  if (["ArrowLeft", "ArrowRight", "PageDown", "PageUp"].includes(e.key)) {
    e.preventDefault();
    ctx.turn((["ArrowLeft", "PageUp"].includes(e.key) ? -1 : 1) * (ctx.rtl && e.key.startsWith("Arrow") ? -1 : 1));
  }
}
