import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { statusIdOf } from "../../../core/contract/links.ts";
import { LINK_OPENING_MS } from "../../../core/contract/request-waits.ts";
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
import { underCap } from "../../ai/core/bot-task-start.ts";
import { goneFetch } from "../../item/core/fetch-result.ts";
import { itemAtGeneration } from "./x-intake-writes.ts";

export const xIntakeKind = defineBotOnlyKind({
  kind: X_INTAKE_TASK,
  context: IntakeContextSchema,
  holds: itemAtGeneration,
  describe: ({ language }) => ({
    instructions: xIntakeInstructions(language),
    schema: z.toJSONSchema(IntakeAnswerSchema, { io: "input" }),
  }),
  prepare: async ({ db, network }, job: ClaimedItemJob) => {
    const [[item], revision, [slots]] = await db.batch([
      db
        .select({ generation: items.generation, normalizedUrl: items.normalizedUrl })
        .from(items)
        .where(eq(items.id, job.itemId)),
      readRevision(db),
      db.select({ free: sql<number>`${underCap(Date.now())}` }).from(sql`(select 1)`),
    ]);

    const statusId = item === undefined ? null : statusIdOf(item.normalizedUrl);

    if (item === undefined || statusId === null) return settled({ writes: [] });

    if (slots?.free === 1) {
      const { goneOnX } = await import("./x-verify.ts");
      const gone = await goneOnX(network, statusId, AbortSignal.timeout(LINK_OPENING_MS));

      if (gone !== null) return settled({ writes: goneFetch(db, job.itemId, gone) });
    }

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
