import { z } from "zod";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { DigestIdSchema } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { ExactSchema, HighlightContextSchema } from "../../../core/contract/highlight-contract.ts";
import { BookmarkWindowSchema } from "../../../core/contract/import-contract.ts";
import { NameListSchema } from "../../../core/contract/item-wire.ts";
import { parseJsonText } from "../../../core/contract/json-text.ts";
import { exceedsNoteLimit } from "../../../core/contract/note-contract.ts";
import { RELATED_MAX } from "../../../core/contract/related-contract.ts";

const DESCRIPTION_MAX_CODE_POINTS = 10_000;
const TOPICS_MAX_BYTES = 100_000;

function isNameList(text: string): boolean {
  return (
    utf8Length(text) <= TOPICS_MAX_BYTES && parseJsonText(NameListSchema, text)?.success === true
  );
}

function storedJson(schema: z.ZodType) {
  return z.string().refine((text) => parseJsonText(schema, text)?.success === true);
}

export const TOPIC_PAGE_CELLS = {
  built_from: storedJson(
    z.array(z.object({ item: z.number().int().positive(), digest: DigestIdSchema })),
  ),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const LOG_ENTRY_CELLS = {
  tags: storedJson(NameListSchema),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const HIGHLIGHT_CELLS = {
  exact: ExactSchema,
  prefix: HighlightContextSchema,
  suffix: HighlightContextSchema,
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const BOOKMARK_WINDOW_CELLS = {
  id: z.literal(1),
  pages: BookmarkWindowSchema,
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const RELATED_CELLS = {
  position: z
    .number()
    .int()
    .min(0)
    .max(RELATED_MAX - 1),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const GITHUB_REPO_CELLS = {
  description: z.string().refine((text) => codePointCount(text) <= DESCRIPTION_MAX_CODE_POINTS),
  topics: z.string().refine((text) => isNameList(text)),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const NOTE_CELLS = {
  body: z.string().refine((text) => !exceedsNoteLimit(text)),
} as const satisfies Readonly<Record<string, z.ZodType>>;
