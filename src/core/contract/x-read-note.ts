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

export const X_POST_GONE_NOTES = ["x-post-absent", "x-post-hidden"] as const;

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
  ...X_POST_GONE_NOTES,
] as const;

export type XReadNote = (typeof X_READ_NOTES)[number];

export type XFetchRetryNote = (typeof X_FETCH_RETRY_NOTES)[number];

export type XPostGoneNote = (typeof X_POST_GONE_NOTES)[number];

export type XStoppedReadNote = (typeof X_STOPPED_READ_NOTES)[number];

export function isXStoppedReadNote(note: XReadNote | null): note is XStoppedReadNote {
  return X_STOPPED_READ_NOTES.some((stoppedNote) => stoppedNote === note);
}

export function isXFetchRetryNote(note: XReadNote | null): note is XFetchRetryNote {
  return X_FETCH_RETRY_NOTES.some((retryNote) => retryNote === note);
}

export function isXPostGone(note: XReadNote | null | undefined): note is XPostGoneNote {
  return X_POST_GONE_NOTES.some((goneNote) => goneNote === note);
}

export const X_READER_FAILURES = {
  "grok-bot": ["bot-key-unopened", "bot-address-refused", "bot-failed", "bot-timed-out"],
  "x-api": [
    "api-key-unopened",
    "api-key-rejected",
    "api-not-enrolled",
    "api-ip-blocked",
    "api-out-of-credits",
    "api-unreachable",
  ],
} as const satisfies Readonly<Record<string, ReadonlyArray<XReadNote>>>;

export function isXReaderFailure(note: XReadNote | null): boolean {
  return Object.values(X_READER_FAILURES).some((failures) =>
    failures.some((each) => each === note),
  );
}

const OWNER_MUST_FIX: ReadonlySet<XReadNote> = new Set([
  "bot-key-unopened",
  "bot-address-refused",
  "api-key-unopened",
]);

export function isTriedDaily(cause: string | null): boolean {
  return Object.values(X_READER_FAILURES).some((failures) =>
    failures.some((each) => each === cause && !OWNER_MUST_FIX.has(each)),
  );
}

export function isNoReaderNote(note: XReadNote | null): boolean {
  return note === "bot-not-set-up" || note === "api-not-set-up";
}

export const X_OWED_READ_NOTES = [
  "bot-not-set-up",
  "api-not-set-up",
  ...X_READER_FAILURES["grok-bot"],
  ...X_READER_FAILURES["x-api"],
] as const;

export function xPostGone(note: XPostGoneNote) {
  return { status: "status", note } as const;
}
