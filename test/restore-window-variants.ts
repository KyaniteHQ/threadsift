import type { RestoreRefusal } from "../src/core/contract/restore-contract.ts";
import { withRecordLines, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const withWindow = (entries: Entries, pages: string) =>
  withRecordLines(entries, "bookmark_window", () => [
    JSON.stringify({ id: 1, pages, created_at: 1, updated_at: 2 }),
  ]);

export const WINDOW_VARIANTS: ReadonlyArray<
  readonly [RestoreRefusal, string, (entries: Entries) => Uint8Array]
> = [
  [
    "format",
    "a bookmark window that is no window",
    (entries) => zipOf(withWindow(entries, "not a bookmark window")),
  ],
  [
    "format",
    "a bookmark window with a post id of 31 digits",
    (entries) => zipOf(withWindow(entries, "9".repeat(31))),
  ],
  [
    "format",
    "a bookmark window with a page of 101 post ids",
    (entries) =>
      zipOf(withWindow(entries, Array.from({ length: 101 }, (_, id) => String(id + 1)).join(","))),
  ],
];
