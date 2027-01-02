import { useContext, useEffect, useState } from "react";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Node } from "@tiptap/core";
import { AppGlyph } from "../AppMenu";
import { usePhone } from "../device";
import { useSheetPreview } from "./bits";
import { Modal } from "./Modal";
import { ItemsContext, SharedSheetsContext, sheetPreviewRows, sheetPreviewCols, sheetRows } from "./docs-context";

// ── Live spreadsheet table embedded in a document: ::sheet[id] ──

function EmbedTable({ rows }: { rows: string[][] }) {
  const head = rows[0] ?? [];
  const body = rows.slice(1);
  const cols = Math.max(head.length, ...body.map((r) => r.length), 1);
  return (
    <div className="embed-table-wrap" tabIndex={0} role="region" aria-label="Spreadsheet table, scrolls sideways">
      <table className="embed-table">
        <thead>
          <tr>
            {Array.from({ length: cols }, (_, i) => (
              <th key={i} scope="col">
                {head[i] ?? ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, ri) => (
            <tr key={ri}>
              {Array.from({ length: cols }, (_, ci) =>
                ci === 0 ? (
                  <th key={ci} scope="row">
                    {r[0] ?? ""}
                  </th>
                ) : (
                  <td key={ci}>{r[ci] ?? ""}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EmbedCards({ rows }: { rows: string[][] }) {
  const head = rows[0] ?? [];
  const body = rows.slice(1).filter((r) => r.some((c) => c !== ""));
  return (
    <div className="embed-cards">
      {body.map((r, ri) => (
        <div key={ri} className="embed-card">
          <b>{r[0] || `Row ${ri + 1}`}</b>
          <dl>
            {head.slice(1).map((h, i) =>
              r[i + 1] !== undefined && r[i + 1] !== "" ? (
                <div key={i}>
                  <dt>{h || `Column ${i + 2}`}</dt>
                  <dd>{r[i + 1]}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </div>
      ))}
    </div>
  );
}

function SheetEmbedView({ node, deleteNode, editor }: NodeViewProps) {
  const items = useContext(ItemsContext);
  const id = String(node.attrs.id ?? "");
  const item = items.find((i) => i.id === id);
  const preview = useSheetPreview(item?.data, item?.version, sheetPreviewRows, sheetPreviewCols);
  const shared = useContext(SharedSheetsContext);
  const snapshot = shared && Object.hasOwn(shared, id) ? shared[id] : undefined;
  const table = snapshot ?? (item && !item.data.driveTrash ? preview : null);
  const name = snapshot?.name ?? item?.data.name;
  const kind = snapshot ? "Table snapshot" : "Live table";
  const live = editor.isEditable;
  const phone = usePhone();
  const [mode, setMode] = useState<"table" | "cards">(phone ? "cards" : "table");
  const [full, setFull] = useState(false);
  const [scrollHint, setScrollHint] = useState(false);
  useEffect(() => {
    if (mode === "table" && table) setScrollHint(phone);
  }, [mode, table, phone]);
  const rows = table ? sheetRows(table.rows) : [];
  const ready = table && (!snapshot || rows.length > 0);
  const shownRows = Math.min(rows.length, 7);
  return (
    <NodeViewWrapper className="doc-sheet-embed" data-sheet-embed={id}>
      <figure contentEditable={false}>
        <figcaption>
          <AppGlyph id="sheets" size={14} />
          <span className="min-w-0 flex-1 truncate font-medium">{name ?? (live ? "Spreadsheet unavailable" : "Spreadsheet table")}</span>
          <span className="doc-embed-kind font-mono text-[10.5px] text-muted">{snapshot?.tab ? `${kind} · ${snapshot.tab}` : kind}</span>
          {ready && (
            <span className="doc-embed-toggle" role="group" aria-label="Table view">
              <button type="button" aria-pressed={mode === "table"} onMouseDown={(e) => e.stopPropagation()} onClick={() => setMode("table")}>
                Table
              </button>
              <button type="button" aria-pressed={mode === "cards"} onMouseDown={(e) => e.stopPropagation()} onClick={() => setMode("cards")}>
                Cards
              </button>
            </span>
          )}
          {ready && (
            <button type="button" className="doc-embed-btn doc-embed-expand" onMouseDown={(e) => e.stopPropagation()} onClick={() => setFull(true)} aria-label={`Expand ${name} full screen`} title="Expand full screen">
              ⤢ Expand
            </button>
          )}
          {live && (
            <button type="button" className="doc-embed-btn" onMouseDown={(e) => e.stopPropagation()} onClick={deleteNode} aria-label="Remove live table">
              Remove
            </button>
          )}
        </figcaption>
        {ready ? (
          <div className="doc-sheet-embed-body">
            {mode === "table" ? (
              <>
                <EmbedTable rows={rows.slice(0, 7)} />
                {scrollHint && <p className="doc-embed-hint font-mono">Scroll sideways for more columns · complete values are kept</p>}
              </>
            ) : (
              <EmbedCards rows={rows.slice(0, 7)} />
            )}
            <p className="preview-note">
              First {shownRows} of {table.totalRows} rows · complete values · {snapshot ? "from the last shared update" : "updates when the spreadsheet changes"}
            </p>
          </div>
        ) : (
          <p className="preview-note p-3">
            {snapshot
              ? "This spreadsheet is empty."
              : item
                ? "Opening spreadsheet preview…"
                : live
                  ? "This spreadsheet was removed or isn't in this account."
                  : "This spreadsheet isn't included in the shared copy. Ask the sender to update the shared view."}
          </p>
        )}
      </figure>
      {full && ready && (
        <Modal close={() => setFull(false)} label={`${name} ${kind.toLowerCase()}`}>
          <div className="embed-full">
            <div className="embed-full-head">
              <div>
                <h2>{name}</h2>
                <p className="font-mono text-[11.5px] text-muted">
                  {kind} from Sheets · {Math.min(rows.length, 24)} of {table.totalRows} rows
                </p>
              </div>
              <span className="doc-embed-toggle" role="group" aria-label="Full screen view">
                <button type="button" aria-pressed={mode === "table"} onClick={() => setMode("table")}>
                  Table
                </button>
                <button type="button" aria-pressed={mode === "cards"} onClick={() => setMode("cards")}>
                  Cards
                </button>
              </span>
            </div>
            {mode === "table" ? <EmbedTable rows={rows.slice(0, 24)} /> : <EmbedCards rows={rows.slice(0, 24)} />}
          </div>
        </Modal>
      )}
    </NodeViewWrapper>
  );
}

export const SheetEmbed = Node.create({
  name: "sheetEmbed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({ id: { default: "" } }),
  parseHTML: () => [{ tag: "div[data-sheet-embed]", getAttrs: (el) => ({ id: (el as HTMLElement).dataset.sheetEmbed ?? "" }) }],
  renderHTML: ({ node }) => ["div", { "data-sheet-embed": node.attrs.id }],
  addNodeView: () => ReactNodeViewRenderer(SheetEmbedView),
  markdownTokenName: "sheetEmbed",
  markdownTokenizer: {
    name: "sheetEmbed",
    level: "block",
    start: (src: string) => src.indexOf("::sheet["),
    tokenize: (src: string) => {
      const m = /^::sheet\[([0-9a-fA-F-]{36})\][ \t]*(?:\n|$)/.exec(src);
      return m ? ({ type: "sheetEmbed", raw: m[0], id: m[1] } as never) : undefined;
    },
  },
  parseMarkdown: (token) => ({ type: "sheetEmbed", attrs: { id: String((token as { id?: string }).id ?? "") } }),
  renderMarkdown: (node: { attrs?: { id?: string } }) => `::sheet[${node.attrs?.id ?? ""}]\n`,
});
