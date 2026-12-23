import { z } from "zod";

import { CommentCountSchema } from "./comment-view.ts";
import { DigestFailureSchema } from "./digest-failure.ts";
import { FETCH_RESULTS } from "./fetch-results.ts";
import { DIGEST_OUTCOMES, KINDS, SOURCES } from "./item-contract.ts";
import { ItemImageSchema } from "./item-image.ts";
import { WAIT_REASONS } from "./job-contract.ts";
import { ReadingProgressSchema } from "./reading-progress.ts";
import { withShownStatus } from "./shown-status.ts";
import { X_READ_NOTES } from "./x-read-note.ts";

export { DigestFailureSchema, ReadingProgressSchema };

export const HttpUrlSchema = z.url({ protocol: /^https?$/u });

export const WaitSchema = z.object({ reason: z.enum(WAIT_REASONS), retryAt: z.number().int() });

export const COVER_CHARACTERS = 640;

export const HIGHLIGHT_LINE_DESCRIPTION = `\`highlightLine\` holds the first line of the newest Highlight, up to ${String(COVER_CHARACTERS)} Unicode code points, or null when the Item has no Highlight. Newest means the latest creation time, then the highest id. A passage that can no longer be found still counts. Grid cards share the title cell height, so a card with no Highlight can have space below its title beside a card with a Highlight.`;

export const NameListSchema = z.array(z.string()).readonly();

export const FirstKeptSchema = z
  .object({ author: z.string().nullable(), text: z.string() })
  .readonly();

export const ItemBaseSchema = z.object({
  id: z.number().int(),
  source: z.enum(SOURCES),
  kind: z.enum(KINDS),
  normalizedUrl: HttpUrlSchema,
  originalUrl: HttpUrlSchema,
  savedAt: z.number().int(),
  postedAt: z
    .number()
    .int()
    .nullable()
    .describe(
      "When the post, comment or article was published, in milliseconds since 1970, or null when the source gave no date. A date before 1970 is negative.",
    ),
  title: z.string().nullable(),
  shownTitle: z
    .string()
    .nullable()
    .describe(
      "The title the library shows for the Item: `digestTitle`, or `title` when the Item has no Digest title. Null when it has neither.",
    ),
  digestTitle: z.string().nullable(),
  digestTopic: z.string().nullable(),
  digestTopicKey: z
    .string()
    .nullable()
    .describe(
      "The key the Instance stores the Item's Topic under, which is the address of its Topic page, or null when the Item has no Topic.",
    ),
  digestOutcome: z.enum(DIGEST_OUTCOMES),
  digestFailure: DigestFailureSchema.nullable(),
  author: z.string().nullable(),
  community: z.string().nullable(),
  fetchedAt: z.number().int().nullable(),
  revision: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "Rises with every stored change to what the Item shows: its link, text, thread, images, repository, Digest, Tags, Topic, Related Items, Highlights and Note. A change to the title of an Item among its Related Items raises it too. A mark as read or unread raises it, and so does a Paste that stores a short link for the Item or finds its short link failing again. Reading progress does not.",
    ),
  fetch: z.enum(FETCH_RESULTS).nullable(),
  xNote: z.enum(X_READ_NOTES).nullable(),
  readingProgress: ReadingProgressSchema.nullable(),
  readToEnd: z
    .boolean()
    .describe(
      "True when the Item is Read: the owner read it to its end or marked it as read. An Item that is not Read and holds a `readingProgress` is Started, and one without is Unread.",
    ),
  stars: z.number().int().nonnegative().nullable(),
  commentCount: CommentCountSchema.nullable(),
  wait: WaitSchema.nullable(),
  image: ItemImageSchema.nullable(),
  fillable: z.boolean(),
  linkOnly: z
    .boolean()
    .describe(
      "True when the Item holds no fetched content: no post text, no saved thread and no repository. Its link and its title, author or community can still be stored.",
    ),
});

export const ArticleWordsSchema = z.number().int().positive();

export const ItemSchema = withShownStatus(
  ItemBaseSchema.extend({
    highlightLine: z.string().nullable().describe(HIGHLIGHT_LINE_DESCRIPTION),
    summary: z
      .string()
      .nullable()
      .describe("The stored Digest's Summary, or null when the Item has no Digest."),
    tags: NameListSchema.describe(
      "Catalog Tag names in Reader order, or an empty array when the Item has no Digest.",
    ),
    articleWords: ArticleWordsSchema.nullable().describe(
      "Word count of the saved Article text, or null when unavailable.",
    ),
    language: z.string().nullable(),
    description: z.string().nullable(),
    excerpt: z.string().nullable(),
    firstKept: FirstKeptSchema.nullable(),
  }),
);

export type Item = z.infer<typeof ItemSchema>;
