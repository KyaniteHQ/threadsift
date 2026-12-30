import { settled } from "../../../core/jobs/job-outcome.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { pickPrompt, readPick, versionOf } from "./related-input.ts";
import type { PickPrompt, PickRead } from "./related-input.ts";
import { emptyOutcome, noDigestOutcome } from "./related-write.ts";

type ReadyPick = Extract<PickRead, { kind: "read" }>;

type RelatedPrepared =
  | { readonly kind: "settled"; readonly outcome: JobOutcome }
  | (Extract<PickPrompt, { kind: "ask" }> & Readonly<Pick<ReadyPick, "source" | "language">>);

function preparedPick(db: Database, read: Readonly<ReadyPick>): RelatedPrepared {
  const { source, language } = read;
  const prompt = pickPrompt(read);

  switch (prompt.kind) {
    case "empty":
      return settled(emptyOutcome(db, versionOf(source)));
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
