import { z } from "zod";

export const ReadingLanguageSchema = z.enum([
  "en",
  "tr",
  "de",
  "fr",
  "es",
  "it",
  "pt",
  "nl",
  "ar",
  "zh",
  "ja",
  "ko",
]);

export type ReadingLanguage = z.infer<typeof ReadingLanguageSchema>;

const LANGUAGE_NAMES: Readonly<Record<ReadingLanguage, string>> = {
  en: "English",
  tr: "Turkish",
  de: "German",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  nl: "Dutch",
  ar: "Arabic",
  zh: "Chinese",
  ja: "Japanese",
  ko: "Korean",
};

export const DEFAULT_READING_LANGUAGE: ReadingLanguage = "en";

export function languageName(language: ReadingLanguage): string {
  return LANGUAGE_NAMES[language];
}
