import type { Item } from "../../../src/core/contract/item-wire.ts";
import { whereOf } from "../../../src/core/contract/link-place.ts";
import { handleOf } from "../../../src/core/contract/reader-text.ts";
import { SAVED_COMMENT, starsLabel } from "../base/text.ts";
import { countLabel } from "../data/item-text.ts";

function commentNote(item: Readonly<Item>): string | null {
  if (item.kind === "reddit-comment") return SAVED_COMMENT;

  return item.commentCount === null ? null : countLabel(item.commentCount);
}

function placeOf(item: Readonly<Item>): string {
  const handle = handleOf(item.source, item.author);

  return item.source === "x" && handle !== "" ? handle : whereOf(item);
}

export function rowFacts(item: Readonly<Item>): Readonly<{
  from: string;
  facts: ReadonlyArray<string>;
}> {
  const stars = item.stars === null ? null : starsLabel(item.stars);

  return {
    from: placeOf(item),
    facts: [commentNote(item), stars, item.language].filter((fact) => fact !== null),
  };
}

export function readerFacts(item: Readonly<Item>): Readonly<{
  from: string;
  author: string;
  comments: string | null;
}> {
  const from = placeOf(item);
  const handle = handleOf(item.source, item.author);

  return {
    from,
    author: handle === from || item.kind === "github-repo" ? "" : handle,
    comments: commentNote(item),
  };
}
