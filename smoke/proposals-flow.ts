import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROPOSALS_PAGE, proposalsEmptyLine } from "../web/src/proposals-text.ts";
import { AI_SETTINGS_LINK } from "../web/src/text.ts";
import { atPhoneWidth, expectNoSidewaysScroll, openFromMasthead } from "./screen-checks.ts";

export async function proposalsFlow(page: Page): Promise<void> {
  await openFromMasthead(page, PROPOSALS_PAGE.masthead);
  await expect(page).toHaveURL(/\/proposals$/u);
  await expect(page).toHaveTitle("Proposals, Threadsift");
  await expect(
    page.getByRole("heading", { level: 1, name: PROPOSALS_PAGE.title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: PROPOSALS_PAGE.emptyHeading, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(proposalsEmptyLine(false, null), { exact: true })).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: AI_SETTINGS_LINK, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(PROPOSALS_PAGE.intro, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Accept|Reject)/u })).toHaveCount(0);

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: PROPOSALS_PAGE.title, exact: true }),
  ).toBeVisible();

  await atPhoneWidth(page, async () => {
    await page.goto("/proposals/");
    await expect(
      page.getByRole("heading", { name: PROPOSALS_PAGE.emptyHeading, exact: true }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}
