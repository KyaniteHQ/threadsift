import type { FetchResult } from "./fetch-results.ts";
import type { FailureReason } from "./item-contract.ts";
import { isXFetchRetryNote } from "./x-read-note.ts";
import type { XFetchRetryNote, XReadNote } from "./x-read-note.ts";

export type ReadCause = Exclude<FetchResult, "ok"> | FailureReason;

type ReadOutcome =
  | { readonly kind: "ok" }
  | { readonly kind: "partial"; readonly note: XFetchRetryNote; readonly kept: boolean }
  | { readonly kind: "failed"; readonly cause: ReadCause; readonly kept: boolean };

export interface ReadColumns {
  readonly reason: FailureReason | null;
  readonly fetch: FetchResult | null;
  readonly xNote: XReadNote | null;
  readonly linkOnly: boolean;
}

const RETRYABLE_CAUSES = ["timeout", "network"] as const;

export function isRetryable(cause: ReadCause): cause is (typeof RETRYABLE_CAUSES)[number] {
  return RETRYABLE_CAUSES.some((retryable) => retryable === cause);
}

export function readOutcomeOf({
  reason,
  fetch,
  xNote,
  linkOnly,
}: Readonly<ReadColumns>): ReadOutcome {
  if (reason !== null) return { kind: "failed", cause: reason, kept: !linkOnly };

  if (isXFetchRetryNote(xNote)) {
    return { kind: "partial", note: xNote, kept: fetch !== "ok" && !linkOnly };
  }

  if (fetch === null || fetch === "ok") return { kind: "ok" };

  return { kind: "failed", cause: fetch, kept: !linkOnly };
}

export function offersReadRetry(read: Readonly<ReadOutcome>, digestSource: boolean): boolean {
  switch (read.kind) {
    case "ok":
      return false;
    case "partial":
      return !digestSource || read.note !== "x-unconfirmed";
    case "failed":
      return isRetryable(read.cause);
    default: {
      const exhaustive: never = read;

      throw new Error(JSON.stringify(exhaustive));
    }
  }
}
