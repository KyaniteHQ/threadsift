import type { Item } from "../../../src/core/contract/item-wire.ts";
import { readOutcomeOf } from "../../../src/core/contract/read-outcome.ts";
import type { ReadCause } from "../../../src/core/contract/read-outcome.ts";
import { isXReaderFailure, isXStoppedReadNote } from "../../../src/core/contract/x-read-note.ts";
import { joinedText } from "../base/joined-text.ts";
import { digestFailureText, NOTICES, TEXT_OWED, failureTitleOf } from "../base/text.ts";
import type { NoticeKey } from "../base/text.ts";
import { X_API_KEPT_NOTICES } from "../base/x-api-text.ts";
import { X_COPY_RESULT } from "../base/x-text.ts";

type ReadNote = NoticeKey | Extract<ReadCause, "timeout" | "network">;

function noteOfCause(cause: ReadCause): ReadNote | null {
  switch (cause) {
    case "gave-up":
    case "rate-limited":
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

  return item.title === null ? noteOfCause(read.cause) : "title-kept";
}

function reasonOf(item: Readonly<Item>, key: ReadNote | null) {
  if (item.status === "failed") return failureTitleOf(item);

  if (key === null) return null;

  if (key === "timeout" || key === "network") return failureTitleOf({ reason: key, xNote: null });

  const read = readOutcomeOf(item);

  return read.kind === "partial" && read.kept && isXStoppedReadNote(read.note)
    ? X_API_KEPT_NOTICES[read.note]
    : NOTICES[key];
}

function readResult(item: Readonly<Item>) {
  const key = noteOf(item);
  const owed = item.linkOnly && isXReaderFailure(item.xNote);
  const reason = joinedText([owed ? TEXT_OWED : null, reasonOf(item, key)], " ");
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

export function itemNotice(item: Readonly<Item>): string | null {
  return joinedText([fetchNote(item), digestNotice(item)], " ");
}
