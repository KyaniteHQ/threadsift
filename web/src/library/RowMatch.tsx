import type { Item } from "../../../src/core/contract/item-wire.ts";
import { TITLE_PART_KINDS } from "../../../src/core/contract/search-contract.ts";
import type { SearchPartKind, SearchPlace } from "../../../src/core/contract/search-contract.ts";
import { searchMarks } from "../../../src/core/contract/search-marks.ts";
import { Marked } from "./Marked.tsx";

export interface RowFound {
  readonly place: SearchPlace;
  readonly words: ReadonlyArray<string>;
}

const PLACE_NAMES: Readonly<Record<SearchPartKind, string>> = {
  title: "In the original title",
  "digest-title": "In the title",
  "post-text": "In the text",
  "key-points": "In the key points",
  topic: "Topic",
  tags: "Tags",
  author: "Author",
  community: "Community",
  site: "Site",
  repository: "In the repository",
  comment: "In a comment",
  highlight: "In your highlight",
  note: "In your note",
};

const TITLE_KINDS: ReadonlySet<SearchPartKind> = new Set(TITLE_PART_KINDS);

export function RowMatch({
  item: { shownTitle },
  found: { place, words },
}: Readonly<{ item: Item; found: RowFound }>) {
  const { kind, text } = place;

  if (TITLE_KINDS.has(kind) && searchMarks(shownTitle ?? "", words).length > 0) return null;

  return (
    <p className="it-highlight it-match">
      <span className="it-place">
        {PLACE_NAMES[kind]}
        {text === null ? null : ":"}
      </span>{" "}
      {text === null ? null : (
        <bdi dir="auto">
          <Marked text={text} words={words} />
        </bdi>
      )}
    </p>
  );
}
