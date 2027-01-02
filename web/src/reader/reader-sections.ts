import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import {
  COMMENTS_TITLE,
  FROM_COMMENTS_LABEL,
  KEY_POINTS_LABEL,
  SECTION_TITLES,
} from "../../../src/core/contract/reader-text.ts";
import type { DetailState } from "./detail-state.ts";
import { HEADING_LEVELS } from "./post-headings.ts";
import type { HeadingLevel, PostHeading } from "./post-headings.ts";
import {
  ALL_REMOVED,
  NONE_KEPT,
  RELATED,
  UNFILTERED_NOTES,
  commentsReadLabel,
} from "./reader-text.ts";

export interface SectionIds {
  readonly keyPoints: string;
  readonly fromComments: string;
  readonly post: string;
  readonly related: string;
  readonly comments: string;
}

export interface ContentsView {
  readonly entries: ReadonlyArray<ContentsEntry>;
  readonly shown: boolean;
  readonly listsComments: boolean;
}

export const NO_CONTENTS: ContentsView = { entries: [], shown: false, listsComments: false };

export type ContentsEntry =
  | {
      readonly kind: "section";
      readonly section: keyof SectionIds;
      readonly title: string;
    }
  | {
      readonly kind: "heading";
      readonly id: string;
      readonly depth: number;
      readonly title: string;
    };

const CONTENTS_MIN = 2;

const HEADING_BUDGET = 12;

export interface CommentsSection {
  readonly note: string | null;
  readonly action: "digest" | "provider" | null;
  readonly running: boolean;
}

export function commentsSectionOf({
  comments: { view, received },
  digest,
}: Readonly<ItemDetail>): CommentsSection | null {
  switch (view.filter) {
    case "absent":
      return null;
    case "removed":
      return { note: ALL_REMOVED, action: null, running: false };
    case "unfiltered":
      return {
        note: UNFILTERED_NOTES[view.cause],
        action: view.action ?? null,
        running: view.cause === "pending",
      };
    case "kept":
    case "nothing-kept": {
      const read = commentsReadLabel(digest?.commentsRead, received);
      const note = view.filter === "kept" ? read : [NONE_KEPT, read].filter(Boolean).join(" ");
      return { note, action: null, running: false };
    }
    default:
      return view satisfies never;
  }
}

export function postTextOf(detail: Readonly<ItemDetail>): string | null {
  return detail.postText === null || detail.postText.trim() === "" ? null : detail.postText;
}

function sectionEntry(section: keyof SectionIds, title: string): ContentsEntry {
  return { kind: "section", section, title };
}

function digestEntries({ digest }: Readonly<ItemDetail>): ReadonlyArray<ContentsEntry> {
  return [
    ...((digest?.keyPoints ?? []).length > 0 ? [sectionEntry("keyPoints", KEY_POINTS_LABEL)] : []),
    ...((digest?.fromComments ?? []).length > 0
      ? [sectionEntry("fromComments", FROM_COMMENTS_LABEL)]
      : []),
  ];
}

export function holdsMine(state: Readonly<DetailState>, visitor: boolean): boolean {
  if (state.status === "failed") return false;

  if (!visitor) return true;

  return (
    state.status === "ready" &&
    (state.detail.note.body !== null || state.detail.highlights.items.length > 0)
  );
}

export function holdsDigestLines(detail: Readonly<ItemDetail>): boolean {
  return digestEntries(detail).length > 0;
}

function commentsEntry(detail: Readonly<ItemDetail>): ReadonlyArray<ContentsEntry> {
  return commentsSectionOf(detail) === null ? [] : [sectionEntry("comments", COMMENTS_TITLE)];
}

function shownLevels(headings: ReadonlyArray<PostHeading>): ReadonlyArray<HeadingLevel> {
  const present = HEADING_LEVELS.filter((level) => headings.some((each) => each.level === level));
  const sizes = present.map((level) => headings.filter((each) => each.level === level).length);

  return present.filter(
    (_, at) =>
      at === 0 || sizes.slice(0, at + 1).reduce((sum, size) => sum + size) <= HEADING_BUDGET,
  );
}

function headingEntries(headings: ReadonlyArray<PostHeading>): ReadonlyArray<ContentsEntry> {
  const levels = shownLevels(headings);

  return headings.flatMap(({ id, level, title }): ReadonlyArray<ContentsEntry> => {
    const rank = levels.indexOf(level);

    return rank < 0 ? [] : [{ kind: "heading", id, depth: rank + 1, title }];
  });
}

export function contentsOf(
  item: Readonly<Item>,
  detail: Readonly<ItemDetail>,
  headings: ReadonlyArray<PostHeading>,
): ContentsView {
  const comments = commentsEntry(detail);
  const entries = [
    digestEntries(detail),
    postTextOf(detail) === null
      ? []
      : [sectionEntry("post", SECTION_TITLES[item.kind]), ...headingEntries(headings)],
    comments,
    detail.related.length === 0 ? [] : [sectionEntry("related", RELATED.title)],
  ].flat();

  const shown = entries.length >= CONTENTS_MIN;

  return { entries, shown, listsComments: shown && comments.length > 0 };
}
