import { z } from "zod";

import { CommentCountSchema } from "./comment-view.ts";
import { DIGEST_FIELDS } from "./digest-fields.ts";
import { FETCH_RESULTS } from "./fetch-results.ts";
import { KINDS, SOURCES } from "./item-contract.ts";
import { ItemImageSchema } from "./item-image.ts";
import { WAIT_REASONS } from "./job-contract.ts";
import { SearchMatchSchema } from "./search-contract.ts";
import { ShownStatusSchema } from "./shown-status.ts";
import { X_READ_NOTES } from "./x-read-note.ts";

export const HttpUrlSchema = z.url({ protocol: /^https?$/u });

export const WaitSchema = z.object({ reason: z.enum(WAIT_REASONS), retryAt: z.number().int() });

export const COVER_CHARACTERS = 640;

const HIGHLIGHT_LINE_DESCRIPTION = `\`highlightLine\` holds the first line of the newest Highlight, up to ${String(COVER_CHARACTERS)} Unicode code points, or null when the Item has no Highlight. Newest means the latest creation time, then the highest id. A passage that can no longer be found still counts. A formula in it can stand as the source of the text writes it, with characters that the saved quote lacks. Grid cards share the title cell height, so a card with no Highlight can have space below its title beside a card with a Highlight.`;

export const NameListSchema = z.array(z.string()).readonly();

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
  ...DIGEST_FIELDS,
  tags: NameListSchema.describe("The Item's Tag names in Reader order."),
  author: z.string().nullable(),
  community: z.string().nullable(),
  revision: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "Rises with every stored change to what the Item shows: its link, text, thread, images, repository, Digest, Tags, Topic, Related Items, Highlights and Note. A change to the title of an Item among its Related Items raises it too. A Paste that stores a short link for the Item or finds its short link failing again raises it too. Opening the Item does not.",
    ),
  fetch: z
    .enum(FETCH_RESULTS)
    .nullable()
    .describe(
      "How the last read of the link ended, or null before the first one. After `no-text`, `too-large`, `wall` (a robot check or sign-in page), `shorter` and `sent-shorter` (less than half of the saved text) an Item that held text keeps it. `cut` stored a text that may be only the start of the article. `replacing` means the owner let the next read store a shorter text.",
    ),
  lostHighlights: z
    .number()
    .int()
    .nonnegative()
    .describe("How many Highlights are kept but have no place in the current text."),
  xNote: z.enum(X_READ_NOTES).nullable(),
  readDaily: z
    .boolean()
    .describe(
      "True when the Item is an X post without content that Threadsift reads by itself once its reader works again. It asks for one such post a day. False after a paid read, which only the owner repeats.",
    ),
  opened: z.boolean().describe("True once the owner has opened the Item in the web app."),
  stars: z.number().int().nonnegative().nullable(),
  commentCount: CommentCountSchema.nullable(),
  wait: WaitSchema.nullable(),
  image: ItemImageSchema.nullable(),
  linkOnly: z
    .boolean()
    .describe(
      "True when the Item holds no fetched content: no post text, no saved thread and no repository. Its link and its title, author or community can still be stored.",
    ),
});

export const ItemSchema = ItemBaseSchema.extend({
  highlightLine: z.string().nullable().describe(HIGHLIGHT_LINE_DESCRIPTION),
  language: z.string().nullable(),
  description: z.string().nullable(),
  excerpt: z.string().nullable(),
  match: SearchMatchSchema.optional(),
})
  .and(ShownStatusSchema)
  .meta({ id: "Item" });

export type Item = z.infer<typeof ItemSchema>;
