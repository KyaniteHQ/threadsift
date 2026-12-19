import { z } from "zod";

export const BATCH_LINKS_MAX = 100;

export const IMPORT_NAME_MAX = 64;

export const IMPORT_CURSOR_MAX = 256;

export const BOOKMARK_IMPORT = "x-bookmarks-marker";

export const ImportNameSchema = z
  .string()
  .regex(
    new RegExp(`^[\\w.-]{1,${String(IMPORT_NAME_MAX)}}$`, "u"),
    `1 to ${String(IMPORT_NAME_MAX)} letters, digits, \`.\`, \`_\` and \`-\``,
  )
  .refine((name) => name !== BOOKMARK_IMPORT, {
    message: "This name is reserved for the bookmark window",
  });

export const ImportSchema = z.object({
  name: ImportNameSchema,
  cursor: z.string().min(1).max(IMPORT_CURSOR_MAX),
});

export const GuardedImportSchema = z.strictObject({
  ...ImportSchema.shape,
  previous: z.string().min(1).max(IMPORT_CURSOR_MAX),
  previousUpdatedAt: z.number().int(),
});

export const UnguardedImportSchema = z.strictObject({
  ...ImportSchema.shape,
  previous: z.null().optional(),
});

export const ImportWriteSchema = z.union([GuardedImportSchema, UnguardedImportSchema]);

export const BOOKMARK_PAGES = 20;
const POST_ID_LENGTH = 30;
export const BOOKMARK_WINDOW_MAX = BOOKMARK_PAGES * BATCH_LINKS_MAX * (POST_ID_LENGTH + 1);
const postId = `[0-9]{1,${String(POST_ID_LENGTH)}}`;
const page = `${postId}(?:,${postId}){0,${String(BATCH_LINKS_MAX - 1)}}`;

export const BookmarkWindowSchema = z
  .string()
  .max(BOOKMARK_WINDOW_MAX)
  .regex(new RegExp(`^${page}(?:;${page}){0,${String(BOOKMARK_PAGES - 1)}}$`, "u"))
  .brand<"BookmarkWindow">();

export type BookmarkWindow = z.infer<typeof BookmarkWindowSchema>;

export const BookmarkWindowWrite = z.strictObject({
  cursor: BookmarkWindowSchema,
  previousUpdatedAt: z.number().int().nullable(),
});

export const BookmarkWindowStateSchema = z.object({
  name: z.literal(BOOKMARK_IMPORT),
  cursor: z.string(),
  updatedAt: z.number().int(),
});

export const ImportStateSchema = ImportSchema.extend({ updatedAt: z.number().int() });

export type BookmarkWindowState = z.infer<typeof BookmarkWindowStateSchema>;

export type ImportWrite = z.infer<typeof ImportWriteSchema>;

export type ImportCursor = z.infer<typeof ImportSchema>;

export type ImportState = z.infer<typeof ImportStateSchema>;
