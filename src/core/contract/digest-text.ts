import { z } from "zod";

import { splitLines } from "./format.ts";
import { isReadableText } from "./plain-text.ts";

export const SHORT_TEXT_MAX = 240;

export const LONG_TEXT_MAX = 1200;

export const DIGEST_TAGS_MAX = 3;

export const DIGEST_KEY_POINTS_MAX = 12;

const SHORT_TEXT_CHECKS = [z.trim(), z.minLength(1), z.maxLength(SHORT_TEXT_MAX)] as const;

const UNREADABLE = { error: "must not hold a control character or a lone surrogate" };

const ReadableShortText = z
  .string()
  .check(...SHORT_TEXT_CHECKS)
  .refine(isReadableText, UNREADABLE);

const DROPPED_FROM_NAME = /[\p{Default_Ignorable_Code_Point}\p{Cn}]/gu;

export function keptInName(name: string): string {
  return name.replaceAll(DROPPED_FROM_NAME, "");
}

export const CatalogName = z
  .string()
  .overwrite(keptInName)
  .check(...SHORT_TEXT_CHECKS)
  .refine(isReadableText, UNREADABLE);

const ReadableSummary = z
  .string()
  .trim()
  .min(1)
  .max(LONG_TEXT_MAX)
  .refine((text) => splitLines(text).length <= 2, { error: "must have at most two lines" })
  .refine((text) => splitLines(text).every((line) => isReadableText(line)), UNREADABLE);

export const READABLE_TEXT = {
  title: ReadableShortText,
  topic: CatalogName,
  tags: z.array(CatalogName).max(DIGEST_TAGS_MAX).readonly(),
  summary: ReadableSummary,
};
