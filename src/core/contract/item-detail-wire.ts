import { z } from "zod";

import { CommentsViewSchema } from "./comment-view.ts";
import { ReaderDigestSchema } from "./digest-schema.ts";
import { HighlightsViewSchema } from "./highlight-contract.ts";
import { SizedImageSchema } from "./item-image.ts";
import { ItemBaseSchema, NameListSchema } from "./item-wire.ts";
import { NoteViewSchema } from "./note-contract.ts";
import { RelatedSchema } from "./related-contract.ts";
import { ShownStatusSchema } from "./shown-status.ts";
import { X_READER_FIELDS } from "./x-reader-wire.ts";

const RepositorySchema = z.object({
  description: z.string().nullable(),
  stars: z.number().int().nonnegative(),
  language: z.string().nullable(),
  license: z.string().nullable(),
  topics: z.array(z.string()).readonly(),
  pushedAt: z.number().int().nullable(),
});

export type Repository = Readonly<z.infer<typeof RepositorySchema>>;

export const ItemDetailSchema = ItemBaseSchema.extend({
  ...X_READER_FIELDS,
  postText: z.string().nullable(),
  textLost: z
    .boolean()
    .describe("True when the Item's text was stored as a file and that file cannot be read."),
  picturesMissing: z
    .number()
    .int()
    .nonnegative()
    .describe("How many pictures of the text could not be downloaded and stay links."),
  tagKeys: NameListSchema.describe(
    "The key of each Tag in `tags`, in the same order. The `tag` filter of the list takes it.",
  ),
  digest: ReaderDigestSchema.nullable(),
  repository: RepositorySchema.nullable(),
  images: z.array(SizedImageSchema).readonly(),
  comments: CommentsViewSchema,
  highlights: HighlightsViewSchema,
  note: NoteViewSchema,
  related: RelatedSchema,
  relatedPending: z.boolean(),
}).and(ShownStatusSchema);

export type ItemDetail = z.infer<typeof ItemDetailSchema>;
