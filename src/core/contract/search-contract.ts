import { z } from "zod";

export const SEARCH_PART_KINDS = [
  "title",
  "post-text",
  "digest-title",
  "key-points",
  "topic",
  "tags",
  "author",
  "community",
  "site",
  "repository",
  "comment",
  "highlight",
  "note",
] as const;

export type SearchPartKind = (typeof SEARCH_PART_KINDS)[number];

export const SEARCH_WORDS_MAX = 8;

export const TITLE_PART_KINDS = ["title", "digest-title"] as const;

export const SearchReportSchema = z
  .object({
    close: z
      .boolean()
      .describe("True when `items` holds close matches, because no Item holds every word."),
    words: z
      .array(z.string())
      .readonly()
      .describe(
        "All the words that were looked for, in a close match also those that a mistyped word resembles. They are folded as the search compares them: lower case, no Latin accents, and a space between two characters of a script that writes no spaces.",
      ),
  })
  .describe("What the search did. Present only when `q` holds a word.");

export type SearchReport = Readonly<z.infer<typeof SearchReportSchema>>;

export const SearchMatchSchema = z
  .object({
    kind: z.enum(SEARCH_PART_KINDS).describe("Which text of the Item it is."),
    text: z
      .string()
      .nullable()
      .describe("The words around the first of them, or null when it cannot be cut out."),
  })
  .describe(
    "Why a search found the Item: its text that holds the most of the words. When no single text holds them all, a title counts last. Present only in the answer to a search.",
  );
