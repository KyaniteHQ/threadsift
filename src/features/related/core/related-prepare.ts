import { SEARCH_INDEXING_RETRY_SECONDS } from "../../../core/contract/search-indexing.ts";
import { millisecondsFrom } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { settled } from "../../../core/kernel/job-outcome.ts";
import type { JobOutcome } from "../../../core/kernel/job-outcome.ts";
import { pickPrompt, readPick } from "./related-input.ts";
import type { PickItem, PickRead } from "./related-input.ts";
import { closedOutcome, emptyOutcome, noDigestOutcome } from "./related-write.ts";

type ReadyPick = Extract<PickRead, { kind: "read" }>;

type RelatedPrepared =
  | { readonly kind: "settled"; readonly outcome: JobOutcome }
  | {
      readonly kind: "ask";
      readonly source: PickItem;
      readonly input: string;
      readonly sent: ReadonlyArray<PickItem>;
    };

const CANDIDATES_CHANGED_RETRY_SECONDS = 5;

function deferred(seconds: number) {
  return {
    deferredUntil: Date.now() + millisecondsFrom(seconds),
    wait: null,
    countsAttempt: false,
    writes: [],
  };
}

function logRefused(
  { source, candidates }: Readonly<ReadyPick>,
  reason: "source-over-cap" | "none-fit",
): void {
  report("related-input-refused", { itemId: source.id, reason, candidates: candidates.length });
}

function preparedPick(db: Database, read: Readonly<ReadyPick>): RelatedPrepared {
  const { source } = read;
  const prompt = pickPrompt(read);

  switch (prompt.kind) {
    case "empty":
      return settled(emptyOutcome(db, source));
    case "refused":
      logRefused(read, prompt.reason);

      return settled(closedOutcome(db, source));
    case "ask":
      return { kind: "ask", source, input: prompt.input, sent: prompt.sent };
    default: {
      const exhaustive: never = prompt;

      return exhaustive;
    }
  }
}

export async function preparedRelated(db: Database, itemId: number): Promise<RelatedPrepared> {
  const read = await readPick(db, itemId);

  switch (read.kind) {
    case "absent":
      return settled(noDigestOutcome(db, itemId));
    case "indexing":
      return settled(deferred(SEARCH_INDEXING_RETRY_SECONDS));
    case "changing":
      return settled(deferred(CANDIDATES_CHANGED_RETRY_SECONDS));
    case "unreadable":
      return settled(closedOutcome(db, read.source));
    case "read":
      return preparedPick(db, read);
    default: {
      const exhaustive: never = read;

      return exhaustive;
    }
  }
}
