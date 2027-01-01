import type { GivenUpRead } from "../../../src/core/contract/fetch-results.ts";
import type { FailureReason } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { whereOf } from "../../../src/core/contract/link-place.ts";
import { isGitHubLink } from "../../../src/core/contract/links.ts";
import { isRetryable, readOutcomeOf } from "../../../src/core/contract/read-outcome.ts";
import type { ReadCause } from "../../../src/core/contract/read-outcome.ts";
import {
  isXPostGone,
  isXReaderFailure,
  isXStoppedReadNote,
} from "../../../src/core/contract/x-read-note.ts";
import { filled } from "../base/filled.ts";
import {
  CARD_TITLES,
  DOUBTS,
  digestFailureText,
  INPUT_ERRORS,
  LAST_TRIED,
  MAYBE_PRIVATE,
  NOTICES,
  TEXT_OWED,
  failureTitleOf,
  lostHighlightsText,
  noticeDetail,
  processingTitle,
} from "../base/text.ts";
import type { NoticeKey } from "../base/text.ts";
import { waitText, whenOf } from "../base/wait-text.ts";
import { X_API_KEPT_NOTICES } from "../base/x-api-text.ts";
import { X_COPY_RESULT, dailyNote } from "../base/x-text.ts";
import type { ItemChange } from "../store/api.ts";
import {
  STOPPING,
  endedNote,
  endedTitle,
  isWholeRun,
  joined,
  linksNamed,
  progressNote,
  savingTitle,
} from "./many-text.ts";
import type { Shown } from "./shown.ts";

export interface Face {
  readonly icon: "spin" | "check" | "refresh" | "warn";
  readonly tone: "tone-acc" | "tone-ok" | "tone-warn";
  readonly title: string;
  readonly name: string | null;
  readonly note: string | null;
  readonly wait: Item["wait"];
  readonly itemTitle: string | null;
  readonly links: ReadonlyArray<string>;
  readonly alert: boolean;
  readonly closes: boolean;
  readonly actions: "open" | "open-retry" | "retry" | "dismiss" | "stop" | "none";
}

type ReadNote = NoticeKey | FailureReason;

function noteOfCause(cause: Exclude<ReadCause, GivenUpRead>): ReadNote | null {
  switch (cause) {
    case "not-requested":
      return null;
    case "timeout":
    case "network":
    case "refused":
    case "unsupported":
    case "redirect-limit":
    case "redirect-stopped":
    case "status":
    case "no-title":
    case "unreadable":
    case "github-token":
      return cause;
    default:
      return cause satisfies never;
  }
}

export function offersFetchRetry(item: Readonly<Item>) {
  if (item.status !== "ready") return false;

  const read = readOutcomeOf(item);

  return (
    (read.kind === "partial" &&
      (isXStoppedReadNote(read.note) || read.note === "api-not-repeated")) ||
    (item.retry === "paste" && item.digestOutcome === "none")
  );
}

export function offersNewText(item: Readonly<Item>): boolean {
  return item.status === "ready" && item.fetch === "shorter" && !item.linkOnly;
}

export function rejectsToken(item: Readonly<Item>): boolean {
  return item.status === "ready" && item.fetch === "github-token";
}

function noteOf(item: Readonly<Item>): ReadNote | null {
  if (item.status === "processing") {
    return null;
  }

  if (item.xNote !== null) {
    return item.xNote;
  }

  const read = readOutcomeOf(item);

  if (read.kind !== "failed") return null;

  if (read.cause === "github-token") return "github-token";

  if (item.source === "x" && read.cause === "unreadable") {
    return read.kept ? "x-kept" : "x-unreadable";
  }

  if (read.cause === "gave-up" || read.cause === "rate-limited") return read.cause;

  return item.title === null ? noteOfCause(read.cause) : "title-kept";
}

type SavedOutcome = "added" | "digested" | "refreshed" | "unchanged" | "redigested";

function holdsNewDigest(item: Readonly<Item>): boolean {
  return item.digestTitle !== null && item.digestOutcome === "none";
}

function savedOutcomeOf(item: Readonly<Item>, change: ItemChange): SavedOutcome {
  switch (change) {
    case "added":
      return holdsNewDigest(item) ? "digested" : "added";
    case "refreshed":
      return item.fetch === "ok" || item.fetch === "cut" ? "refreshed" : "unchanged";
    case "known":
      return "unchanged";
    case "digest-retried":
      return holdsNewDigest(item) ? "redigested" : "unchanged";
    default:
      return change satisfies never;
  }
}

function savedLook(warns: boolean, outcome: SavedOutcome) {
  if (warns) {
    return { icon: "warn", tone: "tone-warn" } as const;
  }

  return outcome === "refreshed"
    ? ({ icon: "refresh", tone: "tone-acc" } as const)
    : ({ icon: "check", tone: "tone-ok" } as const);
}

function doubtOf(item: Readonly<Item>): string | null {
  const read = readOutcomeOf(item);

  if (item.status !== "ready" || read.kind !== "doubtful") return null;

  return DOUBTS[read.doubt][read.kept ? "kept" : "fresh"];
}

function reasonOf(item: Readonly<Item>, key: ReadNote | null) {
  if (item.status === "failed") return failureTitleOf(item);

  if (key === null) return doubtOf(item);

  if (isRetryable(key)) return failureTitleOf({ reason: key, xNote: null });

  const read = readOutcomeOf(item);

  return read.kind === "partial" && read.kept && isXStoppedReadNote(read.note)
    ? X_API_KEPT_NOTICES[read.note]
    : NOTICES[key];
}

function dailyOf(item: Readonly<Item>): string | null {
  return item.readDaily ? dailyNote(item.xNote) : null;
}

function readResult(item: Readonly<Item>) {
  const key = noteOf(item);
  const owed = item.linkOnly && isXReaderFailure(item.xNote);
  const reason = joined([owed ? TEXT_OWED : null, reasonOf(item, key), dailyOf(item)], " ");
  const saved =
    item.xNote === null ||
    owed ||
    key === null ||
    key === "x-fewer-replies" ||
    isXStoppedReadNote(item.xNote)
      ? null
      : item.linkOnly
        ? X_COPY_RESULT.link
        : X_COPY_RESULT.kept;
  return { reason, saved };
}

export function fetchNote(item: Readonly<Item>): string | null {
  const { reason, saved } = readResult(item);
  return saved === null ? reason : `${reason} ${saved}`;
}

function digestNotice(item: Readonly<Item>): string | null {
  return item.digestOutcome === "failed"
    ? digestFailureText(item.digestFailure, item.digestTitle !== null)
    : null;
}

function lostNotice(item: Readonly<Item>): string | null {
  return item.status === "ready" ? lostHighlightsText(item.lostHighlights) : null;
}

export function hasNotice(item: Readonly<Item>): boolean {
  if (item.retry !== null) return true;

  if (item.status === "processing") return false;

  if (item.xNote !== null || lostNotice(item) !== null || doubtOf(item) !== null) return true;

  return item.linkOnly && !rejectsToken(item) && fetchNote(item) !== null;
}

export function itemNotice(item: Readonly<Item>): string | null {
  return joined([fetchNote(item), digestNotice(item), lostNotice(item)], " ");
}

export function isCalmNotice(item: Readonly<Item>): boolean {
  return isXPostGone(item.xNote) && itemNotice(item) === fetchNote(item);
}

function retriesFromCard(item: Readonly<Item>): boolean {
  const read = readOutcomeOf(item);

  return (
    item.retry === "paste" &&
    (item.xNote === "bot-timed-out" ||
      read.kind === "doubtful" ||
      (read.kind === "failed" && (isRetryable(read.cause) || read.cause === "status")))
  );
}

function nameOf(item: Readonly<Item>): string {
  return item.shownTitle ?? whereOf(item);
}

const PLAIN = { name: null, wait: null, itemTitle: null, links: [] } as const;

function savedFace(item: Readonly<Item>, change: ItemChange): Face {
  const outcome = savedOutcomeOf(item, change);
  const failure = change === "digest-retried" ? digestNotice(item) : null;
  const note = failure === null ? itemNotice(item) : fetchNote(item);

  return {
    ...PLAIN,
    ...savedLook(failure !== null || note !== null, outcome),
    title: failure ?? CARD_TITLES[outcome],
    name: nameOf(item),
    note,
    itemTitle: item.shownTitle,
    alert: false,
    closes: true,
    actions: retriesFromCard(item) ? "open-retry" : "open",
  };
}

function readingFace(item: Readonly<Item>): Face {
  const { wait } = item;

  return {
    ...PLAIN,
    icon: "spin",
    tone: "tone-acc",
    title: processingTitle(item),
    name: nameOf(item),
    note: wait === null ? null : waitText(wait, Date.now()),
    wait,
    alert: false,
    closes: false,
    actions: "none",
  };
}

function failedFace(item: Readonly<Extract<Item, { status: "failed" }>>): Face {
  const { saved } = readResult(item);
  return {
    ...PLAIN,
    icon: "warn",
    tone: "tone-warn",
    title: failureTitleOf(item),
    name: nameOf(item),
    note: joined([dailyOf(item), saved, digestNotice(item)], " "),
    alert: true,
    closes: true,
    actions: "retry",
  };
}

function itemFace(item: Readonly<Item>, change: ItemChange): Face {
  switch (item.status) {
    case "processing":
      return readingFace(item);
    case "failed":
      return failedFace(item);
    case "ready":
      return savedFace(item, change);
    default:
      return item satisfies never;
  }
}

function manyFace({ links, progress, ending }: Extract<Shown, { kind: "many" }>): Face {
  const total = links.length;

  if (ending === null || ending === "stopping") {
    return {
      ...PLAIN,
      icon: "spin",
      tone: "tone-acc",
      title: ending === null ? savingTitle(total) : STOPPING,
      note: progressNote(progress, total),
      alert: false,
      closes: false,
      actions: ending === null ? "stop" : "none",
    };
  }

  const isDone = ending.kind === "finished";
  const isWhole = isDone && isWholeRun(progress);

  return {
    ...PLAIN,
    ...savedLook(!isWhole, "added"),
    title: endedTitle(progress, ending, total),
    note: endedNote(progress, ending),
    links: linksNamed(progress),
    alert: !isDone,
    closes: isWhole,
    actions: isDone ? "dismiss" : "retry",
  };
}

function noticeFace({ key, target, at }: Extract<Shown, { kind: "notice" }>): Face {
  const now = Date.now();

  return {
    ...PLAIN,
    icon: "warn",
    tone: "tone-warn",
    title: NOTICES[key],
    note: joined(
      [
        noticeDetail(key),
        key === "gone" && isGitHubLink(target.url) ? MAYBE_PRIVATE : null,
        key === "waiting" && at !== null ? filled(LAST_TRIED, { when: whenOf(at, now) }) : null,
      ],
      " ",
    ),
    alert: true,
    closes: false,
    actions: INPUT_ERRORS.has(key) ? "dismiss" : "retry",
  };
}

export function faceOf(shown: Readonly<Shown>, items: ReadonlyArray<Item>): Face | null {
  if (shown.kind === "many") return manyFace(shown);

  if (shown.kind === "notice") return noticeFace(shown);

  const item = items.find((each) => each.id === shown.itemId);

  return item === undefined ? null : itemFace(item, shown.change);
}

export function announcementsOf(face: Readonly<Face> | null) {
  if (face === null) {
    return { polite: "", alert: "" };
  }

  const said = [face.name === null ? face.title : `${face.title}: ${face.name}`, face.note]
    .filter(Boolean)
    .join(". ");

  return face.alert ? { polite: "", alert: said } : { polite: said, alert: "" };
}
