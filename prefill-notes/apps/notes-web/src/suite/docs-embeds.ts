import type { JSONContent } from "@tiptap/react";
import type { DocxEmbed } from "./docx";

/** Unique attachment or live sheet ids for Drive links and Word downloads. */
export function embedIds(doc: JSONContent, kind?: DocxEmbed["type"]): string[] {
  const out = new Set<string>();
  const walk = (n: JSONContent) => {
    const matches = kind ? n.type === kind : n.type === "attachment" || n.type === "sheetEmbed";
    if (matches && typeof n.attrs?.id === "string" && n.attrs.id) out.add(n.attrs.id);
    n.content?.forEach(walk);
  };
  walk(doc);
  return [...out];
}
