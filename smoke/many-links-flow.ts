import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { endedTitle } from "../web/src/paste/many-text.ts";
import { THREAD_LINK } from "./reader-items.ts";
import { SAVED_PAGE, pasteLink } from "./saved-page-flow.ts";
import { shownText } from "./screen-checks.ts";

const HELD = [SAVED_PAGE.url, THREAD_LINK];

const KNOWN = endedTitle(
  { left: [], sent: HELD.map((url) => ({ url, as: "known" })) },
  { kind: "finished" },
  HELD.length,
);

export async function pasteManyLinks(page: Page): Promise<void> {
  await page.goto("/?view=all");
  await pasteLink(page, HELD.join(" "));
  await expect(shownText(page, KNOWN, { exact: true })).toBeVisible();
}
