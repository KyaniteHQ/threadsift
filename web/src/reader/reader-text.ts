import type { UnfilteredCause } from "../../../src/core/contract/comment-view.ts";
import type { DigestFailure } from "../../../src/core/contract/digest-failure.ts";
import { collapsed, groupedNumber } from "../../../src/core/contract/format.ts";
import { CONTEXT_CODE_POINTS } from "../../../src/core/contract/highlight-anchor.ts";
import type { Source } from "../../../src/core/contract/item-contract.ts";
import { NOTE_MAX_CODE_POINTS } from "../../../src/core/contract/note-contract.ts";
import { PASTED_TEXT_BYTES } from "../../../src/core/contract/pasted-text-contract.ts";
import { UNTITLED } from "../../../src/core/contract/reader-text.ts";
import { STORED_PICTURE_TEXT } from "../../../src/core/contract/reader-url.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";
import { CARD_TITLES, DIGEST_FAILURE_CAUSES, digestFailureText } from "../base/text.ts";
import { PICTURE_LABEL } from "../data/item-text.ts";

export const MORE_LABEL = "More";
export const MINE_LABEL = "Highlights and note";
export const RETURN_LABEL = "Back to the text";
export const PREVIOUS_ITEM = "Previous item";
export const NEXT_ITEM = "Next item";
export const READER_LOADING = "Loading item…";
export const READER_FAILED = "Couldn’t load this item.";
export const READER_STALE = "Couldn’t reload this item. Showing an earlier copy.";
export const DIGEST_PENDING = CARD_TITLES.digesting;
export function digestFailureNote(failure: DigestFailure, hasDigest: boolean): string {
  return `${digestFailureText(failure, hasDigest)}. ${DIGEST_FAILURE_CAUSES[failure]}`;
}

export const NO_POST_TEXT = "This item has no post text.";
export const TEXT_LOST =
  "The saved text of this item is missing from storage. Try again reads the link once more.";

const PICTURE_MISSING = "1 picture couldn’t be saved. Its link opens it on the website.";
const PICTURES_MISSING =
  "{count} pictures couldn’t be saved. Their links open them on the website.";

export function picturesMissingText(count: number): string {
  return plural(count, PICTURE_MISSING, PICTURES_MISSING);
}

export const OFFICIAL_BOX = {
  name: "The post on {source}",
  gone: "{source} no longer shows this post.",
  silent: "{source} didn’t show this post.",
  open: "Open it on {source}.",
} as const;

export const PASTED_TEXT = {
  missing:
    "Reddit doesn’t let Threadsift read this post. Paste the text here if you want it sorted and searchable.",
  paste: "Paste the text",
  edit: "Edit the text",
  field: "Text of the post",
  save: "Save the text",
  cancel: "Cancel",
  saved: "Text saved",
  remove: "Remove the text",
  removing: "Removing…",
  removeAsk:
    "Remove this item’s text? Its digest and the highlights in the text go too. You can’t get them back. The title and your note stay.",
  removed: "Text removed",
  tooLong: `This text is over the limit of ${groupedNumber(PASTED_TEXT_BYTES)} bytes. Shorten it to save.`,
} as const;

export const TEXT_NOT_SAVED = {
  changed:
    "This item changed, so your text wasn’t saved. It is still in the field. Check the item, then save again.",
  failed: "Couldn’t confirm whether this text was saved. It is still in the field. Try again.",
  restoring:
    "Couldn’t save this text during a restore. It is still in the field. Save again after the restore finishes, or cancel it under Backup in Settings.",
  "library-changed":
    "Couldn’t save this text because a restore replaced the library after this page loaded. Copy it from the field, then reload the page.",
} as const;

export const TEXT_NOT_REMOVED = {
  changed: "This item changed, so its text wasn’t removed. Check the item, then remove it again.",
  failed: "Couldn’t confirm that the text was removed. Try again.",
  restoring:
    "Couldn’t remove this text during a restore. Remove it after the restore finishes, or cancel it under Backup in Settings.",
  "library-changed":
    "Couldn’t remove this text because a restore replaced the library after this page loaded. Reload the page.",
} as const;

export const NO_README = "This repository has no Markdown README.";
export const GITHUB_TOPICS_LABEL = "Topics on GitHub";
export const FOLD_HIDE = "Show fewer lines";
export const WRAP_LINES = "Wrap lines";
export const CODE_COPY_FAILED = "The browser blocked copying. Copy the selected code.";
export const DIAGRAM = {
  name: "Mermaid diagram",
  showCode: "Show code",
  showDiagram: "Show diagram",
} as const;
export const TASK_LABEL = "Task";
export const FORMULA_LABEL = "Formula";
export const DRAWING_LABEL = "Drawing";
export const CALLOUT_NAMES = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
} as const;
const READ_ONE = "The agent didn’t read the saved comment.";
const READ_MANY = "The agent read {read} of the {count} saved comments.";

export function commentsReadLabel(read: number | undefined, saved: number): string | null {
  if (read === undefined || read >= saved) return null;

  return plural(saved, READ_ONE, READ_MANY, { read: groupedNumber(read) });
}

export const NONE_KEPT = "The digest found no comments to keep.";

export const MAKE_DIGEST = "Run digest";

export const UNFILTERED_NOTES = {
  pending:
    "Showing comments without a digest. A digest is running. Only kept comments will show once it’s ready.",
  failed: "Showing comments without a digest. The last run failed.",
  "no-provider": "Showing comments without a digest. Save a provider to make one.",
  "not-run": "Showing comments without a digest.",
  older: "Showing comments without the digest because it was made from earlier text.",
} as const satisfies Record<UnfilteredCause, string>;

export const ALL_REMOVED =
  "Every saved comment in this thread was removed, empty, from a bot or only a short agreement.";

export const AUTHOR_LABEL = "Author";
export const SHOW_FULL_COMMENT = "Show full comment";
export const SHOW_LESS = "Show less";
export const WHOLE_PICTURE = "Open the whole picture";
export const HIGHLIGHT_LABEL = "Highlight";
export const COPY_FAILED = "Couldn’t copy";
export const REMOVE_LABEL = "Remove";
export const REMOVE_GROUP = "Remove highlight";
export const RELATED = { title: "Related items", untitled: UNTITLED } as const;
export const CONTENTS_TITLE = "Contents";
export const NO_HIGHLIGHTS = "Select text to highlight it.";
export const KEPT_ANNOUNCEMENT = "Highlight kept";
export const REMOVED_ANNOUNCEMENT = "Highlight removed";
export const KEEP_FAILED =
  "Couldn’t confirm whether this highlight was kept. If the passage isn’t marked, select it again.";
export const KEEP_RESTORING =
  "Couldn’t keep this highlight during a restore. Press Highlight again after it finishes, or cancel it under Backup in Settings.";
export const KEEP_REFUSED =
  "Couldn’t keep this highlight. Select a smaller passage without pictures, footnotes or code.";
export const KEEP_TOO_LONG =
  "Couldn’t keep this highlight because the passage is too long. Select a shorter one.";
export const SELECT_FAILED = "Can’t highlight text because part of the page didn’t load.";
export const REMOVE_FAILED =
  "Couldn’t confirm whether this highlight was removed. Try again if it’s still marked.";

export const KEEP_STALE =
  "Couldn’t keep this highlight because the item’s text changed. Select the passage again once the new text appears.";

export const HIGHLIGHT_NOTE = {
  add: "Add a note",
  change: "Change note",
  label: "Note on this highlight",
  saved: "Note saved",
  changed:
    "The note changed in another tab or on another device, so nothing was removed. Check it, then open the highlight again to remove it.",
} as const;
export const NOTE_LOST = {
  unanswered: "Couldn’t confirm whether your note on “{title}” was saved. Open the item to check.",
  refused: "Couldn’t save your note on “{title}”. Open the item to write it again.",
} as const;
export const NOTE_PLACEHOLDER = "Write a note";
export const NOTE_SAVE = "Save";
export const NOTE_SAVED = "Saved";
export const NOTE_FAILED =
  "Couldn’t confirm whether this note was saved. Your text is still in the field. Try again.";
export const NOTE_RESTORING =
  "Couldn’t save your note during a restore. Your text is still in the field. Press Save again after it finishes, or cancel it under Backup in Settings.";
export const NOTE_REPLACED =
  "Couldn’t save your note because a restore replaced the library after this page loaded. Copy your text from the field, then reload the page.";
export const NOTE_GONE =
  "Couldn’t save your note because its highlight was removed. Copy your text from the field to keep it.";
export const NOTE_TOO_LONG = `This note is over the limit of ${groupedNumber(NOTE_MAX_CODE_POINTS)} characters. Shorten it to save.`;
export const NOTE_CHANGED = "This note changed in another tab or on another device.";
export const NOTE_NEWER_EMPTY = "The newer version is empty.";
export const NOTE_KEEP_MINE = "Save your version";
export const NOTE_USE_NEWER = "Use newer version";
export const NOTE_NEWER_LABEL = "Newer version";

export const FOOTNOTES_LABEL = "Footnotes";
const FOOTNOTE_BACK = "Back to text, footnote {reference}";
const FOOTNOTE_BACK_AGAIN = "Back to text, footnote {reference}, reference {again}";

export const REPOSITORY_LABELS = {
  stars: "Stars",
  language: "Language",
  license: "License",
  pushedAt: "Last push",
} as const;

export const OPEN_LABELS: Readonly<Record<Source, string>> = {
  reddit: "Open on Reddit",
  x: "Open on X",
  github: "Open on GitHub",
  article: "Open article",
  other: "Open link",
};

const NAMED = "{action}: {quote}";
const QUOTE_SHORT_CODE_POINTS = 40;
export const ELLIPSIS = "…";
const CODE_ONE = "Code block, 1 line";
const CODE_MANY = "Code block, {count} lines";
const TABLE_ONE = "Table, 1 column";
const TABLE_MANY = "Table, {count} columns";
const DIAGRAM_MARK_ONE = "1 highlight in the code";
const DIAGRAM_MARK_MANY = "{count} highlights in the code";
const FOLD_SHOW_ONE = "Show 1 line";
const FOLD_SHOW_MANY = "Show all {count} lines";

const REPLY_ONE = "1 reply";
const REPLY_MANY = "{count} replies";
const REPLIES_TOGGLE = "Replies";
const REPLIES_TOGGLE_OF = "Replies to {author}";
export function footnoteBackLabel(referenceIndex: number, rereferenceIndex: number): string {
  const values = {
    reference: String(referenceIndex + 1),
    again: String(rereferenceIndex),
  };

  return filled(rereferenceIndex > 1 ? FOOTNOTE_BACK_AGAIN : FOOTNOTE_BACK, values);
}

export function contextTail(prefix: string): string {
  const points = Array.from(prefix);
  const kept = CONTEXT_CODE_POINTS / 2;

  return points.length > kept ? `${ELLIPSIS}${points.slice(-kept).join("")}` : prefix;
}

export function quoteEnds(exact: string): { readonly head: string; readonly tail: string | null } {
  const points = Array.from(exact);
  const edge = QUOTE_SHORT_CODE_POINTS / 2;

  return points.length > QUOTE_SHORT_CODE_POINTS
    ? { head: points.slice(0, edge).join(""), tail: points.slice(-edge).join("") }
    : { head: exact, tail: null };
}

export function named(action: string, exact: string): string {
  const words = collapsed(exact.replaceAll(STORED_PICTURE_TEXT, PICTURE_LABEL));
  const points = Array.from(words);

  const quote =
    points.length > QUOTE_SHORT_CODE_POINTS
      ? `${points.slice(0, QUOTE_SHORT_CODE_POINTS).join("")}${ELLIPSIS}`
      : words;

  return filled(NAMED, { action, quote });
}

export function codeName(lines: number): string {
  return plural(lines, CODE_ONE, CODE_MANY);
}

export function tableName(columns: number): string {
  return plural(columns, TABLE_ONE, TABLE_MANY);
}

export function diagramMarksLabel(highlights: number): string {
  return plural(highlights, DIAGRAM_MARK_ONE, DIAGRAM_MARK_MANY);
}

export function foldShowLabel(lines: number): string {
  return plural(lines, FOLD_SHOW_ONE, FOLD_SHOW_MANY);
}

export function repliesLabel(count: number): string {
  return plural(count, REPLY_ONE, REPLY_MANY);
}

export function repliesToggleLabel(author: string | null): string {
  return author === null ? REPLIES_TOGGLE : filled(REPLIES_TOGGLE_OF, { author });
}
