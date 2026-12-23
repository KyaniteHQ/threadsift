import type { Item } from "../../src/core/contract/item-wire.ts";
import { whereOf } from "../../src/core/contract/link-place.ts";
import { handleOf } from "../../src/core/contract/reader-text.ts";
import { countLabel } from "./reader-text.ts";
import { SAVED_COMMENT, SOURCE_LABELS } from "./text.ts";

interface RowStrip {
  readonly parts: ReadonlyArray<string>;
  readonly author: string;
}

function commentNote(item: Readonly<Item>): ReadonlyArray<string> {
  if (item.kind === "reddit-comment") return [SAVED_COMMENT];

  const counts = item.commentCount;

  return counts === null ? [] : [countLabel(counts)];
}

function sourceLabel(item: Readonly<Item>): ReadonlyArray<string> {
  return item.source !== "reddit" || item.community === null ? [SOURCE_LABELS[item.source]] : [];
}

function stripNamesAuthor(item: Readonly<Item>): boolean {
  return item.kind === "x-post" && whereOf(item).startsWith("@");
}

export function rowStrip(item: Readonly<Item>): RowStrip {
  if (item.kind === "github-repo") {
    return {
      parts: item.language === null ? sourceLabel(item) : [...sourceLabel(item), item.language],
      author: whereOf(item),
    };
  }

  return {
    parts: [...sourceLabel(item), whereOf(item), ...commentNote(item)],
    author: stripNamesAuthor(item) ? "" : handleOf(item.source, item.author),
  };
}

interface ReaderFacts {
  readonly from: string;
  readonly author: string;
  readonly comments: string | null;
}

export function readerFacts(item: Readonly<Item>): ReaderFacts {
  const handle = handleOf(item.source, item.author);
  const byAuthor = item.source === "x" && handle !== "";
  const [comments = null] = commentNote(item);

  return {
    from: byAuthor ? handle : whereOf(item),
    author: byAuthor || item.kind === "github-repo" ? "" : handle,
    comments,
  };
}
