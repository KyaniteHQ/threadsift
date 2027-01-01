export const APP_LANGUAGE = "en";

export const UNKNOWN_LANGUAGE = "";

export function languageOf(code: string | null): string {
  return code ?? UNKNOWN_LANGUAGE;
}
