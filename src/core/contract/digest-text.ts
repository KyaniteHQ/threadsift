import { z } from "zod";

import { isReadableText } from "./plain-text.ts";

export const SHORT_TEXT_MAX = 240;

export const DIGEST_TAGS_MAX = 3;

export const DIGEST_KEY_POINTS_MAX = 5;

export const DIGEST_FROM_COMMENTS_MAX = 3;

export const DIGEST_LINE_CHARACTERS_MAX = 200;

export const SHORT_POST_CHARACTERS = 600;

const SHORT_TEXT_CHECKS = [z.trim(), z.minLength(1), z.maxLength(SHORT_TEXT_MAX)] as const;

const UNREADABLE = { error: "must not hold a control character or a lone surrogate" };

const ReadableShortText = z
  .string()
  .check(...SHORT_TEXT_CHECKS)
  .refine(isReadableText, UNREADABLE);

const DROPPED_FROM_NAME = /[\p{Default_Ignorable_Code_Point}\p{Cn}]/gu;

function keptInName(name: string): string {
  return name.replaceAll(DROPPED_FROM_NAME, "");
}

export const CatalogName = z
  .string()
  .overwrite(keptInName)
  .check(...SHORT_TEXT_CHECKS)
  .refine(isReadableText, UNREADABLE);

export const READABLE_TEXT = {
  title: ReadableShortText,
  topic: CatalogName,
  tags: z.array(CatalogName).max(DIGEST_TAGS_MAX).readonly(),
};
