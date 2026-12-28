import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { IMPORT, countLabel } from "../web/src/import/import-text.ts";
import { rows } from "./saved-page-flow.ts";
import { menuEntry, openOwnerMenu, shownText } from "./screen-checks.ts";

const IMPORT_IDS = Array.from({ length: 8 }, (_unused, at) => String(2_000_000_001 + at));

const LINKS = IMPORT_IDS.map((id) => `https://x.com/importer/status/${id}`);

export async function importList(page: Page): Promise<void> {
  await page.goto("/?view=all");
  await openOwnerMenu(page);
  await menuEntry(page, IMPORT.title).click();
  await page.getByLabel(IMPORT.boxLabel, { exact: true }).fill(LINKS.join("\n"));
  await page.getByRole("button", { name: IMPORT.start, exact: true }).click();
  await expect(shownText(page, countLabel(LINKS.length, "added"), { exact: true })).toBeVisible();
  await expect(shownText(page, IMPORT.finished, { exact: true })).toBeVisible();
  await page.goto("/?view=all");
  await expect(
    rows(page).filter({ hasText: new RegExp(`x\\.com/i/status/(${IMPORT_IDS.join("|")})`, "u") }),
  ).toHaveCount(IMPORT_IDS.length);
}
