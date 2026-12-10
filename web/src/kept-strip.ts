import type { CSSProperties } from "react";

import type { Item, ListItem } from "../../src/core/contract/item-wire.ts";
import { whereOf } from "../../src/core/contract/link-place.ts";
import { handleOf } from "../../src/core/contract/reader-text.ts";
import { countLabel } from "./reader-text.ts";
import { SAVED_COMMENT, SOURCE_LABELS } from "./text.ts";

export interface ReaderStrip {
  readonly parts: ReadonlyArray<string>;
  readonly author: string;
}

function commentNote(item: Readonly<Item>): ReadonlyArray<string> {
  if (item.kind === "reddit-comment") return [SAVED_COMMENT];

  const counts = item.commentCount;

  return counts === null ? [] : [countLabel(counts, "row")];
}

function sourceLabel(item: Readonly<Item>): ReadonlyArray<string> {
  return item.source !== "reddit" || item.community === null ? [SOURCE_LABELS[item.source]] : [];
}

function stripNamesAuthor(item: Readonly<Item>): boolean {
  return item.kind === "x-post" && whereOf(item).startsWith("@");
}

function keptShare(item: Readonly<Item>): number {
  const counts = item.commentCount;

  return counts === null || counts.filter !== "kept" ? 0 : Math.min(counts.shown / counts.total, 1);
}

export function keptBarStyle(item: Readonly<Item>): CSSProperties {
  return Object.fromEntries([["--kept", keptShare(item)]]);
}

function repositoryStrip(
  item: Readonly<Item>,
  language: string | null,
  reader: boolean,
): ReaderStrip {
  const repository = whereOf(item);
  const place = reader ? repository : language;
  return {
    parts: place === null ? sourceLabel(item) : [...sourceLabel(item), place],
    author: reader ? "" : repository,
  };
}

function strip(item: Readonly<Item>, reader: boolean, language: string | null): ReaderStrip {
  if (item.kind === "github-repo") return repositoryStrip(item, language, reader);
  if (reader && item.source === "x" && item.author !== null) {
    return {
      parts: [...sourceLabel(item), ...commentNote(item)],
      author: handleOf(item.source, item.author),
    };
  }

  return {
    parts: [...sourceLabel(item), whereOf(item), ...commentNote(item)],
    author: stripNamesAuthor(item) ? "" : handleOf(item.source, item.author),
  };
}

export function rowStrip(item: Readonly<ListItem>): ReaderStrip {
  return strip(item, false, item.language);
}

export function readerStrip(item: Readonly<Item>): ReaderStrip {
  return strip(item, true, null);
}
