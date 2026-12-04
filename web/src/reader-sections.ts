import type { CommentCount, CommentsFilter } from "../../src/core/contract/comment-view.ts";
import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import {
  COMMENTS_TITLE,
  SECTION_TITLES,
  SUMMARY_LABEL,
} from "../../src/core/contract/reader-text.ts";
import { HEADING_LEVELS, type HeadingLevel, type PostHeading } from "./post-headings.ts";
import {
  ALL_REMOVED,
  NONE_KEPT,
  RELATED,
  UNFILTERED_NOTES,
  commentsButtonLabels,
} from "./reader-text.ts";

export interface SectionIds {
  readonly summary: string;
  readonly post: string;
  readonly related: string;
  readonly comments: string;
}

export interface ContentsView {
  readonly entries: readonly ContentsEntry[];
  readonly shown: boolean;
  readonly listsComments: boolean;
}

export const NO_CONTENTS: ContentsView = { entries: [], shown: false, listsComments: false };

export type ContentsEntry =
  | {
      readonly kind: "section";
      readonly section: keyof SectionIds;
      readonly title: string;
      readonly count: string | null;
    }
  | {
      readonly kind: "heading";
      readonly index: number;
      readonly depth: number;
      readonly title: string;
    };

const CONTENTS_MIN = 2;

const HEADING_BUDGET = 12;

export interface CommentsSection {
  readonly counts: CommentCount | null;
  readonly note: string | null;
  readonly needsProvider: boolean;
}

export function commentsSectionOf(view: Readonly<CommentsFilter>): CommentsSection | null {
  switch (view.filter) {
    case "absent":
      return null;
    case "removed":
      return { counts: null, note: ALL_REMOVED, needsProvider: false };
    case "unfiltered":
      return {
        counts: view.count,
        note: UNFILTERED_NOTES[view.cause],
        needsProvider:
          view.cause === "no-provider" || (view.cause === "older" && !view.canUpdateOlder),
      };
    case "kept":
      return { counts: view.count, note: null, needsProvider: false };
    case "nothing-kept":
      return { counts: view.count, note: NONE_KEPT, needsProvider: false };
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

export function postTextOf(detail: Readonly<ItemDetail>): string | null {
  return detail.postText === null || detail.postText.trim() === "" ? null : detail.postText;
}

function sectionEntry(
  section: keyof SectionIds,
  title: string,
  count: string | null = null,
): ContentsEntry {
  return { kind: "section", section, title, count };
}

function commentsEntry(detail: Readonly<ItemDetail>): readonly ContentsEntry[] {
  const section = commentsSectionOf(detail.comments.view);

  if (section === null) return [];

  const count = section.counts === null ? null : commentsButtonLabels(section.counts).short;

  return [sectionEntry("comments", COMMENTS_TITLE, count)];
}

function shownLevels(headings: readonly PostHeading[]): readonly HeadingLevel[] {
  const present = HEADING_LEVELS.filter((level) => headings.some((each) => each.level === level));
  const sizes = present.map((level) => headings.filter((each) => each.level === level).length);

  return present.filter(
    (_, at) =>
      at === 0 || sizes.slice(0, at + 1).reduce((sum, size) => sum + size) <= HEADING_BUDGET,
  );
}

function headingEntries(headings: readonly PostHeading[]): readonly ContentsEntry[] {
  const levels = shownLevels(headings);

  return headings.flatMap(({ index, level, title }): readonly ContentsEntry[] => {
    const rank = levels.indexOf(level);

    return rank < 0 ? [] : [{ kind: "heading", index, depth: rank + 1, title }];
  });
}

export function contentsOf(
  item: Readonly<Item>,
  detail: Readonly<ItemDetail>,
  headings: readonly PostHeading[],
): ContentsView {
  const entries = [
    detail.digest === null ? [] : [sectionEntry("summary", SUMMARY_LABEL)],
    postTextOf(detail) === null
      ? []
      : [sectionEntry("post", SECTION_TITLES[item.kind]), ...headingEntries(headings)],
    detail.related.length === 0 ? [] : [sectionEntry("related", RELATED.title)],
    commentsEntry(detail),
  ].flat();

  return {
    entries,
    shown: entries.length >= CONTENTS_MIN,
    listsComments: commentsSectionOf(detail.comments.view) !== null,
  };
}
