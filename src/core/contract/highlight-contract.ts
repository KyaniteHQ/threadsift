import { z } from "zod";

import { codePointCount } from "./code-points.ts";
import { CommentId } from "./comment-id.ts";
import { utf8Length } from "./encoding.ts";
import { CONTEXT_CODE_POINTS } from "./highlight-anchor.ts";
import { NoteViewSchema } from "./note-contract.ts";
import { RevisedItemSchema } from "./revised-item.ts";
import { WholeCount } from "./whole-count.ts";

export const HIGHLIGHT_STATUSES = ["attached", "gone", "ambiguous"] as const;

const HighlightTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("post") }),
  z.object({ kind: z.literal("comment"), commentId: CommentId }),
]);

export const HIGHLIGHT_EXACT_BYTES = 750_000;

export const ExactSchema = z
  .string()
  .refine((quote) => quote.trim() !== "", "a quote holds a character that shows")
  .refine((quote) => quote.isWellFormed(), "a quote is well-formed Unicode")
  .refine(
    (quote) => utf8Length(quote) <= HIGHLIGHT_EXACT_BYTES,
    `a quote holds at most ${String(HIGHLIGHT_EXACT_BYTES)} bytes`,
  );

export const HighlightContextSchema = z
  .string()
  .refine(
    (context) =>
      context.length <= 2 * CONTEXT_CODE_POINTS && codePointCount(context) <= CONTEXT_CODE_POINTS,
    `a context holds at most ${String(CONTEXT_CODE_POINTS)} code points`,
  );

const SelectorSchema = z.object({
  exact: z.string(),
  prefix: z.string(),
  suffix: z.string(),
  hint: WholeCount,
});

export const CreateHighlightRequestSchema = z.object({
  target: HighlightTargetSchema,
  revision: WholeCount,
  selector: SelectorSchema.extend({ exact: ExactSchema }),
});

const Recorded = {
  id: z.number().int().positive(),
  target: HighlightTargetSchema,
  selector: SelectorSchema.omit({ hint: true }),
  note: NoteViewSchema,
};

const HighlightSchema = z.discriminatedUnion("status", [
  z.object({ ...Recorded, status: z.literal("attached"), start: WholeCount }),
  z.object({ ...Recorded, status: z.literal("unattached") }),
]);

export const HighlightsViewSchema = z.object({
  revisions: z.object({ post: WholeCount, comments: WholeCount.nullable() }),
  items: z.array(HighlightSchema).readonly(),
});

export const HighlightResponseSchema = RevisedItemSchema.extend({ highlight: HighlightSchema });

export const RemoveHighlightRequestSchema = z.object({ noteRevision: WholeCount });

export const HighlightConflictSchema = z.object({
  error: z.string(),
  highlight: HighlightSchema,
});

export const SELECTOR_MISMATCH = "selector-mismatch" as const;
export const SelectorMismatchSchema = z.object({
  error: z.string(),
  code: z.literal(SELECTOR_MISMATCH),
});

export type CreateHighlightRequest = z.infer<typeof CreateHighlightRequestSchema>;

export type HighlightTarget = z.infer<typeof HighlightTargetSchema>;

export type Highlight = z.infer<typeof HighlightSchema>;

export type HighlightsView = z.infer<typeof HighlightsViewSchema>;
