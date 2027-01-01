import { z } from "zod";

const LANGUAGE_CODE = /^[a-z]{2,3}$/u;
const PRIMARY_SUBTAG = /^([a-z]{2,3})(?:[-_]|$)/u;

export const LanguageCodeSchema = z.string().regex(LANGUAGE_CODE);

export function languageCodeOf(sent: string): string | null {
  return PRIMARY_SUBTAG.exec(sent.trim().toLowerCase())?.[1] ?? null;
}
