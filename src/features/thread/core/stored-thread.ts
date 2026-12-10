import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import type { SavedXQuote, XAttribution } from "../../../core/contract/x-attribution.ts";
import type { ParsedThread, ThreadParse } from "./thread-parse.ts";

export interface AuthorSource {
  readonly handle: string;
  readonly displayName: string | null;
  readonly pictureSource: string | null;
  readonly quotes: ReadonlyArray<SavedXQuote>;
}
export function attributionOf(
  authors: ReadonlyArray<AuthorSource> | undefined,
  images: ReadonlyArray<{ readonly sourceUrl: string; readonly fileKey: string | null }>,
): XAttribution | null {
  if (authors === undefined || authors.length === 0) return null;
  const files = new Map(images.map((row) => [row.sourceUrl, row.fileKey]));
  return Object.fromEntries(
    authors.map(({ handle, displayName, pictureSource, quotes }) => {
      const file = pictureSource === null ? null : (files.get(pictureSource) ?? null);
      return [
        handle,
        {
          displayName,
          picture: file === null ? null : fileRouteOf(file),
          quotes,
        },
      ];
    }),
  );
}
export interface StoredThread extends ParsedThread {
  readonly authors?: ReadonlyArray<AuthorSource>;
  readonly followUps?: number;
  readonly followUpIds?: ReadonlyArray<string>;
  readonly xApiRead: boolean;
}

export type StoredParse =
  | { readonly kind: "thread"; readonly thread: StoredThread }
  | { readonly kind: "refused"; readonly reason: string };

export function readElsewhere(parse: ThreadParse): StoredParse {
  return parse.kind === "thread"
    ? { kind: "thread", thread: { ...parse.thread, xApiRead: false } }
    : parse;
}
