import { sql } from "drizzle-orm";
import { z } from "zod";

import { AI_LIST_OUTPUT_TOKENS } from "../../../core/contract/ai-contract.ts";
import { defineAiKind } from "../../ai/core/ai-kind.ts";
import { VersionSchema, linkedIds, linksHold, versionOf, versionsHold } from "./related-input.ts";
import { preparedRelated } from "./related-prepare.ts";
import { RELATED_TASK_KIND, relatedPickTask } from "./related-task.ts";
import { pickedWrites } from "./related-write.ts";

const ContextSchema = z
  .object({
    source: VersionSchema,
    sent: z.array(VersionSchema).readonly(),
    linked: z.array(z.number().int().positive()).readonly().optional(),
  })
  .readonly();

export const relatedKind = defineAiKind({
  kind: RELATED_TASK_KIND,
  context: ContextSchema,
  label: "Related pick",
  task: ({ sent }) => relatedPickTask(sent.map(({ id }) => id)),
  current: (context) => sql`(${versionsHold(context)}) and (${linksHold(context)})`,
  prepare: async ({ db }, job) => {
    const linked = await linkedIds(db, job.itemId);
    const prepared = await preparedRelated(db, job.itemId);

    if (prepared.kind === "settled") return prepared;

    const { source, sent, input } = prepared;

    return {
      kind: "ask",
      context: { source: versionOf(source), sent: sent.map((item) => versionOf(item)), linked },
      input,
      inputRevision: source.digest,
      maxOutputTokens: AI_LIST_OUTPUT_TOKENS,
    };
  },
  publish: (db, { context, result }) => ({
    writes: pickedWrites(db, context.source.id, result.picks),
  }),
});
