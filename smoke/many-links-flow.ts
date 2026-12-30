import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NO_COUNTS } from "../web/src/paste/batch-api.ts";
import { endedTitle } from "../web/src/paste/many-text.ts";
import { pasteLink, rows } from "./saved-page-flow.ts";
import { shownText } from "./screen-checks.ts";

const LINKS = Array.from(
  { length: 8 },
  (_unused, at) => `https://example.com/?page=${String(at + 1)}`,
);

const SAVED = endedTitle(
  { done: LINKS.length, counts: { ...NO_COUNTS, added: LINKS.length }, uncounted: 0 },
  { kind: "finished" },
  LINKS.length,
);

export async function pasteManyLinks(page: Page): Promise<void> {
  await page.goto("/?view=all");
  await pasteLink(page, LINKS.join(" "));
  await expect(shownText(page, SAVED, { exact: true })).toBeVisible();
  await expect(
    rows(page).filter({ hasText: /Example Domain|example\.com\/\?page=\d/u }),
  ).toHaveCount(LINKS.length);
}
