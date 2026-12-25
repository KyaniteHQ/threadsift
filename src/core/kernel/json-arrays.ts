import { utf8Length } from "../contract/encoding.ts";
import { JSON_ARRAY_BRACKET_BYTES, STATEMENT_JSON_BYTES } from "../contract/limits.ts";

const SEPARATOR = 1;

export function jsonArrays(elements: ReadonlyArray<string>): ReadonlyArray<string> {
  const arrays: Array<Array<string>> = [];
  let bytes = 0;

  for (const element of elements) {
    const size = utf8Length(element);
    const open = arrays.at(-1);

    if (open === undefined || bytes + SEPARATOR + size > STATEMENT_JSON_BYTES) {
      arrays.push([element]);
      bytes = JSON_ARRAY_BRACKET_BYTES + size;
    } else {
      open.push(element);
      bytes += SEPARATOR + size;
    }
  }

  return arrays.map((array) => `[${array.join(",")}]`);
}
