import { z } from "zod";

import { codePointCount } from "./code-points.ts";
import { COMMENT_ID_MAX } from "./comment-id.ts";
import { X_QUOTES_MAX, X_REPLIES_MAX } from "./limits.ts";
import { WholeCount } from "./whole-count.ts";
import { onlyXImages } from "./x-images.ts";

const X_STATUS_ID_MAX = COMMENT_ID_MAX;

export const StatusIdSchema = z
  .string()
  .regex(/^[1-9]\d*$/u, { error: "must be digits only, with no leading zero" })
  .max(X_STATUS_ID_MAX, { error: `must be at most ${String(X_STATUS_ID_MAX)} digits` });

export const XHandle = z.string().regex(/^[A-Za-z0-9_]+$/u, {
  error: "must be the handle without @, with letters, digits and underscores only",
});

const X_NAME_MAX = 100;

export const XNameSchema = z.string().refine((name) => codePointCount(name) <= X_NAME_MAX);

export function xDisplayName(value: string | undefined): string | null {
  const name = Array.from(value?.trim() ?? "")
    .slice(0, X_NAME_MAX)
    .join("");
  return name === "" ? null : name;
}

const WirePostedAt = z.iso
  .datetime({ offset: true, error: "must be an ISO 8601 date and time or null" })
  .transform((value) => Date.parse(value))
  .nullable();

const StoredPostedAt = z.number().int().nullable();

const Count = WholeCount.nullable();

const PhotoUrls = z.array(z.string()).transform((addresses) => onlyXImages(addresses));

const StoredPhotoUrls = PhotoUrls.readonly();

const WirePhotoUrls = PhotoUrls.default([]).readonly();

const PostText = z.string().refine((text) => text.trim() !== "", { error: "must not be empty" });

const NoPhotoUrls = z.array(z.never()).max(0).default([]).readonly();

function repliesArrayOf<Reply extends z.ZodType>(reply: Reply) {
  return z.array(reply).max(X_REPLIES_MAX, { error: `more than ${String(X_REPLIES_MAX)} replies` });
}

const IDENTITY = {
  displayName: z.string().optional(),
  profileImageUrl: z.string().optional(),
};

const StoredQuoted = z.strictObject({
  id: StatusIdSchema,
  author: XHandle,
  ...IDENTITY,
  text: z.string(),
  postedAt: StoredPostedAt,
  images: StoredPhotoUrls,
});

const quotedOf = <Quoted extends z.ZodType>(quoted: Quoted) =>
  z.array(quoted).max(X_QUOTES_MAX, { error: `more than ${String(X_QUOTES_MAX)} quoted posts` });

const XUserId = z.string().min(1);

const StoredReply = z.strictObject({
  id: StatusIdSchema,
  parentId: StatusIdSchema,
  author: XHandle,
  authorId: XUserId.optional(),
  ...IDENTITY,
  text: z.string(),
  postedAt: StoredPostedAt,
  likes: Count,
  images: StoredPhotoUrls,
});

export const StoredXThreadSchema = z.strictObject({
  leftOut: WholeCount.optional(),
  post: z.strictObject({
    id: StatusIdSchema,
    author: XHandle,
    authorId: XUserId.optional(),
    ...IDENTITY,
    text: z.string(),
    postedAt: StoredPostedAt,
    replies: Count,
    images: StoredPhotoUrls,
    quoted: quotedOf(StoredQuoted),
  }),
  replies: repliesArrayOf(StoredReply),
});

const NO_IDENTITY = { displayName: z.never().optional(), profileImageUrl: z.never().optional() };

const NO_AUTHOR_ID = { authorId: z.never().optional() };

const WireQuoted = StoredQuoted.extend({
  ...NO_IDENTITY,
  postedAt: WirePostedAt,
  images: WirePhotoUrls,
});

const WireReply = StoredReply.extend({
  ...NO_IDENTITY,
  ...NO_AUTHOR_ID,
  postedAt: WirePostedAt,
  images: WirePhotoUrls,
});

export const XBotThreadSchema = StoredXThreadSchema.extend({
  leftOut: z.never().optional(),
  post: StoredXThreadSchema.shape.post.extend({
    ...NO_IDENTITY,
    ...NO_AUTHOR_ID,
    postedAt: WirePostedAt,
    images: WirePhotoUrls,
    quoted: quotedOf(WireQuoted).default([]),
  }),
  replies: repliesArrayOf(WireReply),
});

export const XThreadSchema = XBotThreadSchema.extend({
  post: XBotThreadSchema.shape.post.extend({
    text: PostText,
    images: NoPhotoUrls,
    quoted: quotedOf(WireQuoted.extend({ images: NoPhotoUrls })).default([]),
  }),
  replies: repliesArrayOf(WireReply.extend({ images: NoPhotoUrls })),
});

export type XQuoted = Readonly<z.output<typeof StoredXThreadSchema>["post"]["quoted"][number]>;

export type XReply = Readonly<z.output<typeof StoredXThreadSchema>["replies"][number]>;

export type XPost = Readonly<Omit<z.output<typeof StoredXThreadSchema>["post"], "quoted">> & {
  readonly quoted: ReadonlyArray<XQuoted>;
};

export const VerifiedXThreadSchema = StoredXThreadSchema.extend({
  chosenWith: z.array(StatusIdSchema).readonly().optional(),
});

interface Highlighted {
  readonly highlighted?: ReadonlyArray<string>;
}

export interface XThreadValue
  extends
    Highlighted,
    Readonly<Pick<z.output<typeof VerifiedXThreadSchema>, "leftOut" | "chosenWith">> {
  readonly post: XPost;
  readonly replies: ReadonlyArray<XReply>;
}

export type XReadReply = XReply & {
  readonly replies?: number | null;
  readonly parentAuthorId?: string | undefined;
};

export interface XReadThread extends Highlighted {
  readonly post: XPost;
  readonly replies: ReadonlyArray<XReadReply>;
}
