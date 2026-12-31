import { z } from "zod";

import { CanonicalNumberTextSchema } from "./canonical-number.ts";
import { SOURCES } from "./item-contract.ts";
import { ItemImageSchema } from "./item-image.ts";
import { joinCursor, parseCursor as parseFields } from "./paging.ts";
import { TopicColorSchema } from "./topic-color.ts";

const ENTRY_KINDS = ["highlight", "note"] as const;

export type EntryKind = (typeof ENTRY_KINDS)[number];

const ItemRefSchema = z.object({
  id: z.number().int(),
  source: z.enum(SOURCES),
  title: z.string().nullable(),
  titleLanguage: z.string().nullable(),
  topicColor: TopicColorSchema.nullable(),
  image: ItemImageSchema.nullable(),
  savedAt: z.number().int(),
});

const Shared = {
  id: z.number().int(),
  text: z.string(),
  date: z.number().int(),
  item: ItemRefSchema,
};

export const EntrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("highlight"),
    ...Shared,
    note: z.string().nullable(),
    found: z.boolean(),
    language: z.string().nullable(),
  }),
  z.object({ kind: z.literal("note"), ...Shared }),
]);

export type Entry = z.infer<typeof EntrySchema>;

export interface PageCursor {
  readonly date: number;
  readonly kind: EntryKind;
  readonly id: number;
}

export function formatCursor({ date, kind, id }: Readonly<PageCursor>): string {
  return joinCursor(date, kind, id);
}

const PageCursorSchema = z
  .tuple([CanonicalNumberTextSchema, z.enum(ENTRY_KINDS), CanonicalNumberTextSchema])
  .transform(([date, kind, id]): PageCursor => ({ date, kind, id }));

export function parseCursor(text: string): PageCursor | null {
  return parseFields(text, PageCursorSchema);
}
