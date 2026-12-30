import { SEARCH_PART_KINDS } from "../../../core/contract/search-contract.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";

interface PartFacts {
  readonly of: "content" | "digest" | "item";
  readonly weight: number;
  readonly markdown?: boolean;
}

export const PART_FACTS: Readonly<Record<SearchPartKind, PartFacts>> = {
  title: { of: "content", weight: 10 },
  "post-text": { of: "content", weight: 1, markdown: true },
  "digest-title": { of: "digest", weight: 10 },
  "key-points": { of: "digest", weight: 3 },
  topic: { of: "digest", weight: 6 },
  tags: { of: "digest", weight: 6 },
  author: { of: "content", weight: 5 },
  community: { of: "item", weight: 5 },
  site: { of: "item", weight: 5 },
  repository: { of: "item", weight: 3 },
  comment: { of: "content", weight: 1, markdown: true },
  highlight: { of: "content", weight: 5 },
  note: { of: "item", weight: 5, markdown: true },
};

export const DIGEST_PART_KINDS = SEARCH_PART_KINDS.filter(
  (kind) => PART_FACTS[kind].of === "digest",
);

export const WITHDRAWN_PART_KINDS = SEARCH_PART_KINDS.filter(
  (kind) => PART_FACTS[kind].of !== "item",
);
