import type { XReadNote } from "../../../core/contract/x-read-note.ts";

export type XRefusalCategory = "answer-refused" | "fewer-replies";

export const NOTE_OF_REFUSAL = {
  "answer-refused": "x-answer-refused",
  "fewer-replies": "x-fewer-replies",
} as const satisfies Readonly<Record<XRefusalCategory, XReadNote>>;
