import type { SearchPartKind } from "../../../core/schema/search-tables.ts";

type KindsWithoutGroup<Groups extends Readonly<Record<string, ReadonlyArray<SearchPartKind>>>> =
  Exclude<SearchPartKind, Groups[keyof Groups][number]>;

function everyKindGrouped<
  const Groups extends Readonly<Record<string, ReadonlyArray<SearchPartKind>>>,
>(groups: Groups & ([KindsWithoutGroup<Groups>] extends [never] ? unknown : never)): Groups {
  return groups;
}

export const PART_GROUPS = everyKindGrouped({
  title: ["title"],
  postText: ["post-text"],
  digest: ["digest-title", "key-points", "tags"],
  tags: ["tags"],
  comments: ["comment"],
  repository: ["repository"],
  highlights: ["highlight"],
  notes: ["note"],
});
