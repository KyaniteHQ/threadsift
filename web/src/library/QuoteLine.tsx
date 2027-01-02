import { STORED_PICTURE_TEXT } from "../../../src/core/contract/reader-url.ts";
import { QuoteText } from "../kit/QuoteText.tsx";
import { Marked } from "./Marked.tsx";

const NO_WORDS: ReadonlyArray<string> = [];

export function QuoteLine({
  text,
  words = NO_WORDS,
}: Readonly<{ text: string; words?: ReadonlyArray<string> }>) {
  const shown = text.replaceAll(STORED_PICTURE_TEXT, " ").trim();

  return shown === "" ? <QuoteText text={text} /> : <Marked text={shown} words={words} />;
}
