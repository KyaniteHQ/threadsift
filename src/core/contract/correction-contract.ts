import { z } from "zod";

import { ITEM_CHANGED_CODE } from "./access-contract.ts";
import { catalogKey, hasTwoCapitalizations } from "./catalog-key.ts";
import { READABLE_TEXT } from "./digest-text.ts";
import { WholeCount } from "./whole-count.ts";

export const CORRECTIONS_MAX = 50;

const { title, topic, tags } = READABLE_TEXT;

const ItemId = z.number().int().positive();

function areDifferent(values: ReadonlyArray<number | string>): boolean {
  return new Set(values).size === values.length;
}

const CorrectionSchema = z
  .strictObject({
    id: ItemId,
    revision: WholeCount,
    title: title.optional(),
    topic: topic.optional(),
    tags: tags
      .refine((names) => areDifferent(names.map((name) => catalogKey(name))), {
        error: "names the same Tag twice",
      })
      .optional(),
  })
  .refine((sent) => [sent.title, sent.topic, sent.tags].some((field) => field !== undefined), {
    error: "changes nothing: send title, topic or tags",
  })
  .readonly();

export type Correction = z.output<typeof CorrectionSchema>;

export const CorrectionRequestSchema = z.strictObject({
  library: z.string().min(1),
  changes: z
    .array(CorrectionSchema)
    .min(1)
    .max(CORRECTIONS_MAX)
    .refine((changes) => areDifferent(changes.map(({ id }) => id)), {
      error: "names the same Item twice",
    })
    .refine(
      (changes) =>
        !hasTwoCapitalizations(changes.flatMap((change) => change.topic ?? [])) &&
        !hasTwoCapitalizations(changes.flatMap((change) => change.tags ?? [])),
      { error: "writes one Topic or Tag with two different capitals" },
    )
    .readonly(),
});

const RevisionsSchema = z.array(z.object({ id: ItemId, revision: WholeCount })).readonly();

export type Revisions = z.output<typeof RevisionsSchema>;

export const CorrectedSchema = z.object({ items: RevisionsSchema });

export const CorrectionConflictSchema = z.object({
  error: z.string(),
  code: z.literal(ITEM_CHANGED_CODE),
  items: RevisionsSchema,
});
