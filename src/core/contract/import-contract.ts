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

export const BOOKMARK_IMPORT = "x-bookmarks-marker";

const BOOKMARK_PAGES = 20;
const POST_ID_LENGTH = 30;
const BOOKMARK_WINDOW_MAX = BOOKMARK_PAGES * BATCH_LINKS_MAX * (POST_ID_LENGTH + 1);
const PostId = z
  .string()
  .regex(/^[0-9]+$/u)
  .max(POST_ID_LENGTH);

const BookmarkWindow = z
  .string()
  .max(BOOKMARK_WINDOW_MAX)
  .refine((value) => {
    if (value === "-") return true;
    const pages = value.split(";");
    return (
      pages.length <= BOOKMARK_PAGES &&
      pages.every((page) => {
        const ids = page.split(",");
        return ids.length <= BATCH_LINKS_MAX && ids.every((id) => PostId.safeParse(id).success);
      })
    );
  });

export const BookmarkMarkerWrite = z.strictObject({
  cursor: BookmarkWindow,
  previousUpdatedAt: z.number().int().nullable(),
});

export const ImportStateSchema = z.union([
  ImportSchema.extend({ updatedAt: z.number().int() }),
  z.object({
    name: z.literal(BOOKMARK_IMPORT),
    cursor: BookmarkWindow,
    updatedAt: z.number().int(),
  }),
]);

export type ImportWrite = z.infer<typeof ImportWriteSchema>;

export type ImportCursor = z.infer<typeof ImportSchema>;

export type ImportState = z.infer<typeof ImportStateSchema>;
