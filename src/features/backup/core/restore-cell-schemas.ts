import { z } from "zod";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { ExactSchema, HighlightContextSchema } from "../../../core/contract/highlight-contract.ts";
import { BookmarkWindowSchema } from "../../../core/contract/import-contract.ts";
import { HttpUrlSchema, NameListSchema } from "../../../core/contract/item-wire.ts";
import { parseJsonText } from "../../../core/contract/json-text.ts";
import { itemAddressFor } from "../../../core/contract/link-place.ts";
import { exceedsNoteLimit } from "../../../core/contract/note-contract.ts";
import { RELATED_MAX } from "../../../core/contract/related-contract.ts";
import { WAITING_STATES } from "../../../core/contract/waiting-contract.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";

const DESCRIPTION_MAX_CODE_POINTS = 10_000;
const TOPICS_MAX_BYTES = 100_000;

function isNameList(text: string): boolean {
  return (
    utf8Length(text) <= TOPICS_MAX_BYTES && parseJsonText(NameListSchema, text)?.success === true
  );
}

const NoteCell = z.string().refine((text) => !exceedsNoteLimit(text));

export const HIGHLIGHT_CELLS = {
  exact: ExactSchema,
  prefix: HighlightContextSchema,
  suffix: HighlightContextSchema,
  note: NoteCell,
  note_revision: WholeCount,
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

const WithoutCredentialsSchema = HttpUrlSchema.pipe(
  z.string().refine((address) => itemAddressFor(address, "owner") === address),
);

export const WAITING_LINK_CELLS = {
  normalized_url: WithoutCredentialsSchema,
  typed_url: WithoutCredentialsSchema,
  leads_to: WithoutCredentialsSchema.nullable(),
  state: z.enum(WAITING_STATES),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const NOTE_CELLS = {
  body: NoteCell,
} as const satisfies Readonly<Record<string, z.ZodType>>;
