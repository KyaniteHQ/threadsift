import {
  HighlightsListResponseSchema,
  HighlightsReadResponseSchema,
} from "../src/core/contract/highlights-page-wire.ts";
import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import type { SaveNoteRequest } from "../src/core/contract/note-contract.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { keepPassage } from "./lost-highlight-fixtures.ts";

export const keepNote = (
  instance: Instance,
  instant: number,
  {
    itemId,
    body,
    revision,
  }: Readonly<Pick<SaveNoteRequest, "body" | "revision"> & { itemId: number }>,
) =>
  atClock(
    () => instant,
    () =>
      instance.read("PUT", `/api/items/${String(itemId)}/note`, NoteResponseSchema, {
        body,
        revision,
      }),
  );

export const keepAt = (instance: Instance, instant: number, itemId: number, passage: string) =>
  atClock(
    () => instant,
    () => keepPassage(instance, itemId, passage),
  );

export const keepEach = (instance: Instance, itemId: number, passages: ReadonlyArray<string>) =>
  inOrder(passages, async (passage) => {
    await keepPassage(instance, itemId, passage);
  });

export const pageOf = (instance: Instance, query = "") =>
  instance.read("GET", `/api/highlights${query}`, HighlightsListResponseSchema);

export const pageAfter = (instance: Instance, cursor: string) =>
  instance.read("GET", `/api/highlights?cursor=${cursor}`, HighlightsReadResponseSchema);

export const entryLines = (page: Awaited<ReturnType<typeof pageOf>>) =>
  page.entries.map(({ kind, id, text }) => `${kind}:${String(id)}:${text}`);
