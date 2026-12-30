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

export const TITLE_PART_KINDS = ["title", "digest-title"] as const;

export const SearchReportSchema = z
  .object({
    close: z
      .boolean()
      .describe(
        "True when no Item holds every word. The Items are then the ones that hold the most of the words, at least half of them, and a word the library does not hold counts as the words it resembles.",
      ),
    words: z
      .array(z.string())
      .readonly()
      .describe(
        "The words that were looked for, folded as the search compares them: lower case, no Latin accents, and a space between two characters of a script that writes no spaces.",
      ),
    places: z
      .array(
        z.object({
          id: z.number().int().describe("The Item."),
          kind: z.enum(SEARCH_PART_KINDS).describe("Which text of the Item it is."),
          text: z
            .string()
            .nullable()
            .describe("The words around the first of them, or null when it cannot be cut out."),
        }),
      )
      .readonly()
      .describe(
        "Why each Item is in `items`: its text that holds the most of the words. When no single text holds them all, a title counts last.",
      ),
  })
  .describe("What the search did. Present only when `q` holds a word.");

export type SearchReport = Readonly<z.infer<typeof SearchReportSchema>>;

export type SearchPlace = SearchReport["places"][number];
