import { settled } from "../../../core/jobs/job-outcome.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { pickPrompt, readPick, versionOf } from "./related-input.ts";
import type { PickPrompt, PickRead } from "./related-input.ts";
import { closedOutcome, emptyOutcome, noDigestOutcome } from "./related-write.ts";

type ReadyPick = Extract<PickRead, { kind: "read" }>;

type RelatedPrepared =
  | { readonly kind: "settled"; readonly outcome: JobOutcome }
  | (Extract<PickPrompt, { kind: "ask" }> & Readonly<Pick<ReadyPick, "source" | "language">>);

function logRefused(
  { source, candidates }: Readonly<ReadyPick>,
  reason: Extract<PickPrompt, { kind: "refused" }>["reason"],
): void {
  report("related-input-refused", { itemId: source.id, reason, candidates: candidates.length });
}

function preparedPick(db: Database, read: Readonly<ReadyPick>): RelatedPrepared {
  const { source, language } = read;
  const prompt = pickPrompt(read);

  switch (prompt.kind) {
    case "empty":
      return settled(emptyOutcome(db, versionOf(source)));
    case "refused":
      logRefused(read, prompt.reason);

      return settled(closedOutcome(db, versionOf(source)));
    case "ask":
      return { kind: "ask", source, language, input: prompt.input, sent: prompt.sent };
    default:
      return prompt satisfies never;
  }
}

export async function preparedRelated(db: Database, itemId: number): Promise<RelatedPrepared> {
  const read = await readPick(db, itemId);

  switch (read.kind) {
    case "absent":
      return settled(noDigestOutcome(db, itemId));
    case "read":
      return preparedPick(db, read);
    default:
      return read satisfies never;
  }
}
