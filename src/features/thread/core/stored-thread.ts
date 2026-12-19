import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import type { XAttribution } from "../../../core/contract/x-attribution.ts";
import type { XPostRole } from "../../../core/contract/x-post-contract.ts";
import type { ParsedThread, ThreadParse } from "./thread-parse.ts";

export interface AuthorSource {
  readonly handle: string;
  readonly displayName: string | null;
  readonly pictureSource: string | null;
}

export interface PlacedXPost {
  readonly id: string;
  readonly role: XPostRole;
  readonly author: string;
  readonly postedAt: number | null;
  readonly start: number;
  readonly end: number;
}
export type StoredImages = ReadonlyArray<{
  readonly sourceUrl: string;
  readonly fileKey: string | null;
}>;

export function attributionOf(
  authors: ReadonlyArray<AuthorSource> | undefined,
  images: StoredImages,
): XAttribution | null {
  if (authors === undefined || authors.length === 0) return null;
  const files = new Map(images.map((row) => [row.sourceUrl, row.fileKey]));
  return Object.fromEntries(
    authors.map(({ handle, displayName, pictureSource }) => {
      const file = pictureSource === null ? null : (files.get(pictureSource) ?? null);
      return [
        handle,
        {
          displayName,
          picture: file === null ? null : fileRouteOf(file),
        },
      ];
    }),
  );
}
export interface RedditThread extends ParsedThread {
  readonly source: "reddit";
  readonly linkedUrl: string | null;
  readonly postLink: string | null;
  readonly archivedAt: number | null;
}

export interface XThread extends ParsedThread {
  readonly source: "x";
  readonly authors?: ReadonlyArray<AuthorSource>;
  readonly posts: ReadonlyArray<PlacedXPost>;
  readonly xApiRead: boolean;
}

export type StoredThread = RedditThread | XThread;

export type StoredParse = ThreadParse<StoredThread>;

interface HeaderColumns {
  readonly linkedUrl: string | null;
  readonly postLink: string | null;
  readonly archivedAt: number | null;
  readonly attribution: XAttribution | null;
  readonly xApiRead: boolean;
}

export function headerColumnsOf(
  thread: Readonly<StoredThread>,
  images: StoredImages,
): HeaderColumns {
  switch (thread.source) {
    case "reddit": {
      const { linkedUrl, postLink, archivedAt } = thread;

      return {
        linkedUrl,
        postLink,
        archivedAt,
        attribution: null,
        xApiRead: false,
      };
    }

    case "x": {
      const { authors, xApiRead } = thread;

      return {
        linkedUrl: null,
        postLink: null,
        archivedAt: null,
        attribution: attributionOf(authors, images),
        xApiRead,
      };
    }

    default: {
      return thread satisfies never;
    }
  }
}
