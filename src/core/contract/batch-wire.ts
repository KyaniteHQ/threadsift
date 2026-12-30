import { z } from "zod";

import { ErrorResponseSchema } from "./error-wire.ts";
import { BATCH_LINKS_MAX, ImportWriteSchema, StoredCursorSchema } from "./import-contract.ts";
import { SaveItemRequestSchema } from "./save-wire.ts";
import { UNSAVED_CODES } from "./waiting-contract.ts";

const BatchLinkSchema = z.strictObject({
  url: SaveItemRequestSchema.shape.url,
  digest: SaveItemRequestSchema.shape.digest,
});

export type BatchLink = Readonly<z.infer<typeof BatchLinkSchema>>;

export const BatchRequestSchema = z.object({
  links: z.array(BatchLinkSchema).min(1).max(BATCH_LINKS_MAX).readonly(),
  import: ImportWriteSchema.optional(),
});

export const BatchInvalidSchema = ErrorResponseSchema.extend({
  field: z.union([z.literal("import"), z.number().int().nonnegative()]).optional(),
});

export const BatchResponseSchema = z.object({
  results: z
    .array(
      z.object({
        outcome: z.enum(["added", "known", "refused"]),
        code: z.enum(UNSAVED_CODES).optional(),
      }),
    )
    .readonly(),
  import: StoredCursorSchema.nullable(),
});
