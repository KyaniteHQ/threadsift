import { keyOfFileRoute } from "./file-keys.ts";

const READABLE_URL = /^(?:https?:|mailto:|#)/iu;

export function isReadableUrl(url: string): boolean {
  return READABLE_URL.test(url) || keyOfFileRoute(url) !== null;
}

export function readerUrl(url: string): string {
  return isReadableUrl(url) ? url : "";
}

export const STORED_PICTURE_TEXT = "\uFFFC";

export function pictureText(alt: string, src: string): string {
  if (alt !== "") return alt;

  return keyOfFileRoute(src) === null ? readerUrl(src) : STORED_PICTURE_TEXT;
}
