import type { Segment } from "./model";

export type BookHit = { page: number; text: string; segment: Segment };

export async function findPages(
  query: string,
  total: number,
  readPage: (page: number) => string | Promise<string>,
  cancelled: () => boolean,
  progress: (rows: BookHit[]) => void,
) {
  const rows: BookHit[] = [];
  const needle = query.toLowerCase();
  let skipped = 0;
  for (let page = 0; page < total && !cancelled(); page++) {
    let text = "";
    try {
      text = await readPage(page);
    } catch {
      skipped++;
    }
    const at = text.toLowerCase().indexOf(needle);
    if (at >= 0) {
      rows.push({
        page,
        text: text.slice(Math.max(0, at - 45), at + query.length + 70),
        segment: { page, start: at, end: at + query.length, quote: text.slice(at, at + query.length) },
      });
    }
    if (page % 10 === 0 && !cancelled()) {
      progress([...rows]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return { rows, skipped };
}
