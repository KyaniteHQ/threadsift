import { z } from "zod";

const X_STOPPED_READ_NOTES = [
  "api-replies-over-limit",
  "api-replies-rate-limited",
  "api-replies-out-of-credits",
  "api-replies-refused",
  "api-replies-unanswered",
] as const;

const X_FETCH_RETRY_NOTES = ["bot-timed-out", "x-unconfirmed", ...X_STOPPED_READ_NOTES] as const;

export const X_READ_NOTES = [
  "bot-not-set-up",
  "bot-key-unopened",
  "bot-address-refused",
  "bot-failed",
  "bot-unavailable",
  "api-not-set-up",
  "api-key-unopened",
  "api-key-rejected",
  "api-not-enrolled",
  "api-ip-blocked",
  "api-out-of-credits",
  "api-refused",
  "api-unreachable",
  "api-answer-unreadable",
  ...X_FETCH_RETRY_NOTES,
  "x-answer-refused",
  "x-fewer-replies",
  "x-post-absent",
] as const;

export type XReadNote = (typeof X_READ_NOTES)[number];

export const XFetchRetryNoteSchema = z.enum(X_FETCH_RETRY_NOTES);

export type XFetchRetryNote = (typeof X_FETCH_RETRY_NOTES)[number];

export type XStoppedReadNote = (typeof X_STOPPED_READ_NOTES)[number];

export function isXStoppedReadNote(note: XReadNote | null): note is XStoppedReadNote {
  return X_STOPPED_READ_NOTES.some((stoppedNote) => stoppedNote === note);
}

export function isXFetchRetryNote(note: XReadNote | null): note is XFetchRetryNote {
  return X_FETCH_RETRY_NOTES.some((retryNote) => retryNote === note);
}

export const X_POST_ABSENT = { status: "status", note: "x-post-absent" } as const;
