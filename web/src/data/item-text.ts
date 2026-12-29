import type { CommentCount } from "../../../src/core/contract/comment-view.ts";
import { groupedNumber } from "../../../src/core/contract/format.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";
import { ageLabel } from "../base/saved-label.ts";

export const PICTURE_LABEL = "Image";

const POSTED = "posted {when}";
const COMMENT_ONE = "1 comment, {selection}";
const COMMENT_MANY = "{count} comments, {selection}";
const KEPT_COUNT = "{kept} kept";
const SHOWN_COUNT = "{shown} shown";

export function itemNameOf({
  shownTitle,
  normalizedUrl,
}: Readonly<Pick<Item, "shownTitle" | "normalizedUrl">>): string {
  return shownTitle ?? shownUrl(normalizedUrl);
}

export function postedLabel(postedAt: number, now: number): string {
  return filled(POSTED, { when: ageLabel(postedAt, now) });
}

export function countLabel(counts: Readonly<CommentCount>): string {
  const selection =
    counts.filter === "kept"
      ? filled(KEPT_COUNT, { kept: groupedNumber(counts.kept) })
      : filled(SHOWN_COUNT, { shown: groupedNumber(counts.shown) });

  return plural(counts.total, COMMENT_ONE, COMMENT_MANY, { selection });
}
