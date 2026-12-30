import { sql } from "drizzle-orm";
import { z } from "zod";

import { AI_DEADLINE_MS } from "../../../core/contract/ai-contract.ts";
import { ReadingLanguageSchema } from "../../../core/contract/reading-language.ts";
import { defineItemJob } from "../../../core/jobs/job-spec.ts";
import { defineAiKind } from "../../ai/core/ai-kind.ts";
import { languageHolds } from "../../ai/core/ai-settings-revision.ts";
import { VersionSchema, versionOf, versionsHold } from "./related-input.ts";
import { preparedRelated } from "./related-prepare.ts";
import { RELATED_TASK_KIND, relatedPickTask } from "./related-task.ts";
import { pickedWrites } from "./related-write.ts";

const ContextSchema = z
  .object({
    source: VersionSchema,
    sent: z.array(VersionSchema).readonly(),
    language: ReadingLanguageSchema,
  })
  .readonly();

export const relatedKind = defineAiKind({
  kind: RELATED_TASK_KIND,
  context: ContextSchema,
  label: "Related pick",
  task: ({ sent, language }) =>
    relatedPickTask(
      sent.map(({ id }) => id),
      language,
    ),
  holds: (context) => sql`${versionsHold(context)} and ${languageHolds(context.language)}`,
  prepare: async ({ db }, job) => {
    const prepared = await preparedRelated(db, job.itemId);

    if (prepared.kind === "settled") return prepared;

    const { source, sent, language, input } = prepared;

    return {
      kind: "ask",
      context: {
        source: versionOf(source),
        sent: sent.map((item) => versionOf(item)),
        language,
      },
      input,
      basis: undefined,
      inputRevision: source.digest,
    };
  },
  publish: (db, { context, result }) => ({
    writes: pickedWrites(db, context.source.id, result.picks),
  }),
});

export const relatedPickHandler = defineItemJob("related_pick", {
  deadlineMs: AI_DEADLINE_MS,
  blockedBy: ["digest"],
  attempt: relatedKind.attempt,
});
