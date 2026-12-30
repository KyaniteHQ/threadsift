import { eq } from "drizzle-orm";
import { z } from "zod";

import { statusIdOf } from "../../../core/contract/links.ts";
import {
  IntakeAnswerSchema,
  IntakeContextSchema,
  X_INTAKE_TASK,
  intakeInputText,
  xIntakeInstructions,
} from "../../../core/contract/x-intake-contract.ts";
import { settled } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedItemJob } from "../../../core/jobs/job-outcome.ts";
import { items } from "../../../core/schema/schema.ts";
import { defineBotOnlyKind } from "../../ai/core/ai-kind.ts";
import { readRevision, revisionOf } from "../../ai/core/ai-settings-revision.ts";
import { itemAtGeneration } from "./x-intake-writes.ts";

export const xIntakeKind = defineBotOnlyKind({
  kind: X_INTAKE_TASK,
  context: IntakeContextSchema,
  holds: itemAtGeneration,
  describe: ({ language }) => ({
    instructions: xIntakeInstructions(language),
    schema: z.toJSONSchema(IntakeAnswerSchema, { io: "input" }),
  }),
  prepare: async ({ db }, job: ClaimedItemJob) => {
    const [[item], revision] = await db.batch([
      db
        .select({ generation: items.generation, normalizedUrl: items.normalizedUrl })
        .from(items)
        .where(eq(items.id, job.itemId)),
      readRevision(db),
    ]);

    const statusId = item === undefined ? null : statusIdOf(item.normalizedUrl);

    if (item === undefined || statusId === null) return settled({ writes: [] });

    const { normalizedUrl: url, generation } = item;
    const { language } = revisionOf(revision);

    return {
      kind: "ask",
      context: { itemId: job.itemId, generation, statusId, url, language },
      input: intakeInputText({ url, statusId }),
      inputRevision: generation,
    };
  },
});
