import type { Item } from "../storage.ts";
import { format, matchesView, progressOrder, title, type BooksView, type Reading } from "./model.ts";

export type BookFormatFilter = "" | "PDF" | "EPUB";

export type LibraryFilterOptions = {
  query: string;
  view: BooksView;
  bookFormat: BookFormatFilter;
  sort: string;
};

export function filterLibraryBooks(
  members: readonly Item[],
  getReading: (item: Item) => Reading,
  options: LibraryFilterOptions,
): Item[] {
  const needle = options.query.toLowerCase();
  return members
    .filter((i) => {
      const b = getReading(i);
      return (
        (!options.bookFormat || format(i) === options.bookFormat) &&
        [i.data.name, title(i, b), b.author].join(" ").toLowerCase().includes(needle) &&
        matchesView(options.view, b)
      );
    })
    .sort((a, b) =>
      options.sort === "Title"
        ? title(a, getReading(a)).localeCompare(title(b, getReading(b)))
        : options.sort === "Author"
          ? (getReading(a).author || "").localeCompare(getReading(b).author || "")
          : options.sort === "Reading progress"
            ? progressOrder(
                { title: title(a, getReading(a)), reading: getReading(a) },
                { title: title(b, getReading(b)), reading: getReading(b) },
              )
            : getReading(b).opened - getReading(a).opened,
    );
}

export function pickContinueReading(
  shown: readonly Item[],
  getReading: (item: Item) => Reading,
  options: Pick<LibraryFilterOptions, "view" | "query" | "sort">,
): Item | undefined {
  if (options.view.kind !== "builtin" || options.view.name !== "Library" || options.query || options.sort !== "Recent") {
    return undefined;
  }
  return shown.find((i) => !getReading(i).finished && getReading(i).total);
}
