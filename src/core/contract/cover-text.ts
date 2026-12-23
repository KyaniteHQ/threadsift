import { z } from "zod";

import { collapsed } from "./format.ts";
import type { Item } from "./item-wire.ts";
import { whereOf } from "./link-place.ts";
import { shortened } from "./shortened.ts";

export const CoverTextSchema = z
  .object({ kind: z.enum(["quote", "place"]), text: z.string() })
  .readonly();

export type CoverText = z.infer<typeof CoverTextSchema>;

type CoverSource = Readonly<
  Pick<
    Item,
    | "source"
    | "kind"
    | "normalizedUrl"
    | "originalUrl"
    | "community"
    | "shownTitle"
    | "excerpt"
    | "description"
    | "firstKept"
  >
>;

const QUOTE_CHARACTERS = 40;
const OPENING_LETTERS = 24;
const FIRST_SENTENCE = /^.+?[.!?](?=\s|$)/u;

function openingOf(text: string): string {
  return text
    .replaceAll(/[^\p{L}\p{N}]/gu, "")
    .slice(0, OPENING_LETTERS)
    .toLowerCase();
}

function quoteFrom(text: string): string {
  const [sentence = text] = FIRST_SENTENCE.exec(text) ?? [];

  return shortened(sentence, QUOTE_CHARACTERS);
}

export function coverTextOf(item: CoverSource): CoverText {
  const title = openingOf(item.shownTitle ?? "");
  const own = [item.excerpt, item.description, item.firstKept?.text]
    .map((text) => collapsed(text ?? ""))
    .find((text) => text !== "" && openingOf(text) !== title);

  return own === undefined
    ? { kind: "place", text: whereOf(item) }
    : { kind: "quote", text: quoteFrom(own) };
}
