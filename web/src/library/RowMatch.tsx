import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { SearchPartKind } from "../../../src/core/contract/search-contract.ts";
import { languageOf } from "../base/language.ts";
import { QuoteLine } from "./QuoteLine.tsx";

const PLACE_NAMES: Readonly<Record<SearchPartKind, string>> = {
  title: "In the original title",
  "digest-title": "In the title",
  "post-text": "In the text",
  "key-points": "In the digest",
  topic: "Topic",
  tags: "Tags",
  author: "Author",
  community: "Community",
  site: "Website",
  repository: "In the repository",
  comment: "In a comment",
  highlight: "In your highlight",
  note: "In your note",
};

export function RowMatch({
  item: { match, title, digestTitle, digestLanguage, postLanguage, shownTitle },
  words,
}: Readonly<{ item: Item; words: ReadonlyArray<string> }>) {
  if (match === undefined) return null;

  const { kind, text } = match;
  const titles: Partial<Record<SearchPartKind, string | null>> = {
    title,
    "digest-title": digestTitle,
  };

  const languages: Partial<Record<SearchPartKind, string | null>> = {
    "digest-title": digestLanguage,
    "key-points": digestLanguage,
    "post-text": postLanguage,
  };

  if (titles[kind] === shownTitle) return null;

  return (
    <p className="it-highlight it-match">
      <span className="it-place">
        {PLACE_NAMES[kind]}
        {text === null ? null : ":"}
      </span>{" "}
      {text === null ? null : (
        <bdi dir="auto" lang={languageOf(languages[kind] ?? null)}>
          <QuoteLine text={text} words={words} />
        </bdi>
      )}
    </p>
  );
}
