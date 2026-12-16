import { prefixWithin, utf8Length } from "../../../core/contract/encoding.ts";
import { searchText } from "../../../core/contract/search-terms.ts";

const ROW_BYTES = 1_900_000;
const UTF8_UNIT_BYTES = 3;

export function foldedPart(body: string): string {
  const text = searchText(body);

  if ((body.length + text.length) * UTF8_UNIT_BYTES <= ROW_BYTES) return text;

  const fitting = prefixWithin(text, Math.max(0, ROW_BYTES - utf8Length(body)));

  return fitting.length === text.length || text.charAt(fitting.length) === " "
    ? fitting
    : fitting.slice(0, Math.max(0, fitting.lastIndexOf(" ")));
}
