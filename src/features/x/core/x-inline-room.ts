import { utf8Length } from "../../../core/contract/encoding.ts";
import { INLINE_TEXT_BYTES } from "../../../core/contract/limits.ts";
import { PART_SEPARATOR } from "../../../core/contract/x-quote-block.ts";

export function partBytes(part: string): number {
  return utf8Length(`${PART_SEPARATOR}${part}`);
}

export function roomBefore(note: string): number {
  return INLINE_TEXT_BYTES - partBytes(note);
}

export function roomAfter(lead: string, note: string): number {
  return roomBefore(note) - utf8Length(lead);
}
