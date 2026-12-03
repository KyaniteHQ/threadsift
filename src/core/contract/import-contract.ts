import { z } from "zod";

export const BATCH_LINKS_MAX = 100;

export const IMPORT_NAME_MAX = 64;

export const IMPORT_CURSOR_MAX = 256;

export const ImportNameSchema = z
  .string()
  .regex(
    new RegExp(`^[\\w.-]{1,${String(IMPORT_NAME_MAX)}}$`, "u"),
    `1 to ${String(IMPORT_NAME_MAX)} letters, digits, \`.\`, \`_\` and \`-\``,
  );

export const BOOKMARK_IMPORT = "x-bookmarks-marker";

const BatchImportName = ImportNameSchema.refine((name) => name !== BOOKMARK_IMPORT, {
  message: "This name is reserved for the bookmark marker",
});

export const ImportSchema = z.object({
  name: BatchImportName,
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

const BOOKMARK_PAGES = 20;
const POST_ID_LENGTH = 30;
const BOOKMARK_WINDOW_MAX = BOOKMARK_PAGES * BATCH_LINKS_MAX * (POST_ID_LENGTH + 1);
const postId = `[0-9]{1,${String(POST_ID_LENGTH)}}`;
const page = `${postId}(?:,${postId}){0,${String(BATCH_LINKS_MAX - 1)}}`;

export const BookmarkWindowSchema = z
  .string()
  .max(BOOKMARK_WINDOW_MAX)
  .regex(new RegExp(`^(?:-|${page}(?:;${page}){0,${String(BOOKMARK_PAGES - 1)}})$`, "u"))
  .brand<"BookmarkWindow">();

export type BookmarkWindow = z.infer<typeof BookmarkWindowSchema>;

export const BookmarkMarkerWrite = z.strictObject({
  cursor: BookmarkWindowSchema,
  previousUpdatedAt: z.number().int().nullable(),
});

export const BatchImportStateSchema = ImportSchema.extend({ updatedAt: z.number().int() });

export const ImportStateSchema = z.union([
  BatchImportStateSchema.extend({ name: BatchImportName.brand<"BatchImportName">() }),
  z.object({
    name: z.literal(BOOKMARK_IMPORT),
    cursor: BookmarkWindowSchema,
    updatedAt: z.number().int(),
  }),
]);

export type ImportWrite = z.infer<typeof ImportWriteSchema>;

export type ImportCursor = z.infer<typeof ImportSchema>;

export type BatchImportState = z.infer<typeof BatchImportStateSchema>;

export type ImportState = z.infer<typeof ImportStateSchema>;
