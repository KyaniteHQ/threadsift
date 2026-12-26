import { searchTerms } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { similarItems } from "../../item/core/similar-items.ts";

const FUNCTION_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

const TERMS_MAX = 12;

const CANDIDATES_MAX = 20;

export function relatedTerms({
  title,
  tags,
}: Readonly<{ title: string; tags: ReadonlyArray<string> }>): ReadonlyArray<string> {
  const words = [...tags.flatMap((tag) => searchTerms(tag)), ...searchTerms(title)];

  return [...new Set(words)].filter((word) => !FUNCTION_WORDS.has(word)).slice(0, TERMS_MAX);
}

export function candidateIds(db: Database, sourceId: number, terms: ReadonlyArray<string>) {
  return similarItems(db, { itemId: sourceId, terms, most: CANDIDATES_MAX });
}
