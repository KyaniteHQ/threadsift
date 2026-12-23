import { collapsed } from "../../src/core/contract/format.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { whereOf } from "../../src/core/contract/link-place.ts";
import { shortened } from "./shortened.ts";

type CoverText = Readonly<{ kind: "quote" | "place"; text: string }>;

const COVER_CHARACTERS = 40;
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

  return shortened(sentence, COVER_CHARACTERS);
}

export function coverTextOf(item: Readonly<Item>): CoverText {
  const title = openingOf(item.shownTitle ?? "");
  const own = [item.excerpt, item.description, item.firstKept?.text]
    .map((text) => collapsed(text ?? ""))
    .find((text) => text !== "" && openingOf(text) !== title);

  return own === undefined
    ? { kind: "place", text: whereOf(item) }
    : { kind: "quote", text: quoteFrom(own) };
}
