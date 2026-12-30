const X_STOPPED_READ_NOTES = [
  "api-replies-over-limit",
  "api-replies-rate-limited",
  "api-replies-out-of-credits",
  "api-replies-refused",
  "api-replies-unanswered",
] as const;

const X_FETCH_RETRY_NOTES = [
  "bot-timed-out",
  "x-unconfirmed",
  "api-not-repeated",
  ...X_STOPPED_READ_NOTES,
] as const;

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

export type XFetchRetryNote = (typeof X_FETCH_RETRY_NOTES)[number];

export type XStoppedReadNote = (typeof X_STOPPED_READ_NOTES)[number];

export function isXStoppedReadNote(note: XReadNote | null): note is XStoppedReadNote {
  return X_STOPPED_READ_NOTES.some((stoppedNote) => stoppedNote === note);
}

export function isXFetchRetryNote(note: XReadNote | null): note is XFetchRetryNote {
  return X_FETCH_RETRY_NOTES.some((retryNote) => retryNote === note);
}

const GROK_BOT_FAILURES = [
  "bot-key-unopened",
  "bot-address-refused",
  "bot-failed",
  "bot-timed-out",
] as const satisfies ReadonlyArray<XReadNote>;

const X_API_FAILURES = [
  "api-key-unopened",
  "api-key-rejected",
  "api-not-enrolled",
  "api-ip-blocked",
  "api-out-of-credits",
  "api-unreachable",
] as const satisfies ReadonlyArray<XReadNote>;

const NO_READER_NOTES = [
  "bot-not-set-up",
  "api-not-set-up",
] as const satisfies ReadonlyArray<XReadNote>;

export const X_READER_FAILURES = {
  "grok-bot": GROK_BOT_FAILURES,
  "x-api": X_API_FAILURES,
} as const;

export function isXReaderFailure(note: XReadNote | null): boolean {
  return [...GROK_BOT_FAILURES, ...X_API_FAILURES].some((failure) => failure === note);
}

export function isNoReaderNote(note: XReadNote | null): boolean {
  return NO_READER_NOTES.some((missing) => missing === note);
}

export const X_OWED_READ_NOTES = [
  ...NO_READER_NOTES,
  ...GROK_BOT_FAILURES,
  ...X_API_FAILURES,
] as const;

export const X_POST_ABSENT = { status: "status", note: "x-post-absent" } as const;
