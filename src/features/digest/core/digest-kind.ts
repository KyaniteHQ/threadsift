import { z } from "zod";

import { digestFailureOf } from "../../../core/contract/digest-failure.ts";
import { languageCodeOf } from "../../../core/contract/language-code.ts";
import { ReadingLanguageSchema } from "../../../core/contract/reading-language.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import { keptNotUpdated, markDigest } from "../../../core/digest-state/digest-marker.ts";
import { settled } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedItemJob } from "../../../core/jobs/job-outcome.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { defineAiKind } from "../../ai/core/ai-kind.ts";
import { readRevision, revisionOf } from "../../ai/core/ai-settings-revision.ts";
import { catalogOf, catalogReads } from "../../catalog/core/catalog.ts";
import { digestInput, promptCurrent } from "./digest-input.ts";
import { preparedDigest } from "./digest-prepare.ts";
import { digestStored } from "./digest-publish.ts";
import { DIGEST_TASK_KIND, digestTask } from "./digest-task.ts";

const ContextSchema = z
  .object({
    itemId: z.number().int().positive(),
    generation: z.number().int().min(0),
    submitted: z.array(z.string()).readonly(),
    language: ReadingLanguageSchema,
    post: z.object({ characters: WholeCount, bytes: WholeCount }).readonly(),
  })
  .readonly();

export const digestKind = defineAiKind({
  kind: DIGEST_TASK_KIND,
  context: ContextSchema,
  label: "Digest",
  task: ({ language }) => digestTask(language),
  holds: promptCurrent,
  prepare: async (ports, job: ClaimedItemJob) => {
    const [[item], revision, ...reads] = await ports.db.batch([
      digestInput(ports.db, job.itemId),
      readRevision(ports.db),
      ...catalogReads(ports.db),
    ]);

    if (item === undefined) {
      return settled({ writes: keptNotUpdated(ports.db, job.itemId, "text-empty") });
    }

    const { language } = revisionOf(revision);
    const catalog = catalogOf(reads);
    const prepared = await preparedDigest(ports, job, item, { catalog, language });

    if (prepared.kind === "settled") return prepared;

    const { post, prompt } = prepared;

    return {
      kind: "ask",
      context: {
        itemId: item.id,
        generation: item.generation,
        submitted: prompt.submitted,
        language,
        post,
      },
      input: prompt.input,
      inputRevision: item.generation,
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
  refused: (db, { itemId }, reason) => [markDigest(db, itemId, digestFailureOf(reason))],
  publish: async (db, answered) => {
    const { context } = answered;
    const { language: sent, ...digest } = answered.result;
    const { language } = context;
    const postLanguage = languageCodeOf(sent);
    const submitted = new Set(context.submitted);
    const { stored } = await digestStored(
      db,
      { id: context.itemId, generation: context.generation, supplied: null },
      {
        ...digest,
        fromComments: digest.fromComments.filter(({ comment }) => submitted.has(comment)),
      },
      {
        post: context.post,
        inReadingLanguage: postLanguage === language,
        languages: { language, postLanguage },
        commentsRead: submitted.size,
        catalog:
          answered.executor === "model"
            ? { kind: "checked", ...answered.basis }
            : { kind: "unchecked" },
      },
    );

    return stored;
  },
});
