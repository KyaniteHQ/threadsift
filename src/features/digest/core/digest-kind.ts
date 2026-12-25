import { z } from "zod";

import { digestFailureOf } from "../../../core/contract/digest-failure.ts";
import { keptNotUpdated, markDigest } from "../../../core/digest-state/digest-marker.ts";
import { settled } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedItemJob } from "../../../core/jobs/job-outcome.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { defineBasedAiKind } from "../../ai/core/ai-kind.ts";
import { catalogOf, catalogReads } from "../../wiki/core/catalog.ts";
import { digestInput, promptCurrent } from "./digest-input.ts";
import { preparedDigest } from "./digest-prepare.ts";
import { digestStored } from "./digest-publish.ts";
import { DIGEST_TASK } from "./digest-task.ts";

const ContextSchema = z
  .object({
    itemId: z.number().int().positive(),
    generation: z.number().int().min(0),
    submitted: z.array(z.string()).readonly(),
  })
  .readonly();

export const digestKind = defineBasedAiKind({
  kind: DIGEST_TASK.kind,
  context: ContextSchema,
  label: "Digest",
  task: () => DIGEST_TASK,
  current: promptCurrent,
  holds: promptCurrent,
  prepare: async (ports, job: ClaimedItemJob) => {
    const [[item], ...read] = await ports.db.batch([
      digestInput(ports.db, job.itemId),
      ...catalogReads(ports.db),
    ]);

    if (item === undefined) {
      return settled({ writes: keptNotUpdated(ports.db, job.itemId, "text-empty") });
    }

    const prepared = await preparedDigest(ports, job, item, catalogOf(read));

    if (prepared.kind === "settled") return prepared;

    const { catalog, prompt } = prepared;

    return {
      kind: "ask",
      context: { itemId: item.id, generation: item.generation, submitted: prompt.submitted },
      input: prompt.input,
      inputRevision: item.generation,
      maxOutputTokens: prompt.maxOutputTokens,
      basis: { version: catalog.version, staleRequeues: job.staleRequeues },
      started: (taskId) => {
        report("digest-comments-submitted", {
          taskId,
          itemId: item.id,
          generation: item.generation,
          ...prompt.counts,
        });
      },
    };
  },
  refused: (db, { itemId }, reason) => ({
    writes: [markDigest(db, itemId, digestFailureOf(reason))],
  }),
  publish: (db, answered) =>
    digestStored(
      db,
      {
        id: answered.context.itemId,
        generation: answered.context.generation,
        supplied: null,
      },
      answered.result,
      {
        source: {
          executor: "model",
          taskId: answered.taskId,
          provider: answered.by.provider,
          model: answered.by.model,
          catalog:
            answered.executor === "model"
              ? { kind: "checked", ...answered.basis }
              : { kind: "unchecked" },
          submitted: answered.context.submitted,
        },
      },
    ),
});
