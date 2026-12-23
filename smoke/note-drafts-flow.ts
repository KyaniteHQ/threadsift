import type { Page } from "@playwright/test";

import { NOTE_ONLY_HERE } from "../web/src/reader-text.ts";

export const DRAFTS = "threadsift.note-draft.";

export const onlyHere = (page: Page) => page.getByText(NOTE_ONLY_HERE, { exact: true });

export const refuse = (page: Page, refused: boolean): Promise<void> =>
  page.evaluate((on) => {
    document.documentElement.dataset["refused"] = String(on);
  }, refused);

declare global {
  interface Storage {
    storeItem?: (key: string, text: string) => void;
  }
}

export function refusableDrafts(prefix: string): void {
  const own = Object.getOwnPropertyDescriptors(Storage.prototype);

  Object.defineProperty(Storage.prototype, "storeItem", own.setItem);

  Storage.prototype.setItem = function set(key: string, text: string): void {
    if (key.startsWith(prefix) && document.documentElement.dataset["refused"] === "true") {
      throw new DOMException("full", "QuotaExceededError");
    }

    this.storeItem?.(key, text);
  };
}
