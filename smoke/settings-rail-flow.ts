import { type Page, expect } from "@playwright/test";

import { SCOPES } from "../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { EXPORT_TEXT } from "../web/src/export-text.ts";
import { OBSIDIAN_TEXT } from "../web/src/obsidian-text.ts";
import { BOT_STATES, X_TEXT } from "../web/src/x-text.ts";
import { atPhoneWidth, expectNoSidewaysScroll, expectTarget } from "./screen-checks.ts";

const RAIL_WIDTH_PX = 200;

const SECTION_COUNT = 10;

const sectionHeading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 2, name, exact: true });

async function expectScopesAndStates(page: Page): Promise<void> {
  const scopes = page.getByRole("group", { name: SETTINGS.scopesLabel, exact: true });
  const checkboxes = scopes.getByRole("checkbox");

  await expect(checkboxes).toHaveCount(SCOPES.length);
  await expect(checkboxes.first()).toHaveAccessibleDescription(SETTINGS.scopeHintRead);

  const tops = await scopes
    .locator("label")
    .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().top));

  expect(new Set(tops).size).toBe(SCOPES.length);
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));

  const states = page.locator("#x-posts dl");

  await expect(states.locator("dt").first()).toHaveText(X_TEXT.botLabel, { ignoreCase: true });
  await expect(states.locator("dd").first()).toHaveText(
    new RegExp(`^(${Object.values(BOT_STATES).join("|")})$`, "u"),
  );
}

async function expectCommandsWrap(page: Page): Promise<void> {
  const boxes = await page.locator(".cmd-box").all();

  await Promise.all(
    boxes.map(async (box) => {
      await expect(box.getByRole("button", { name: SETTINGS.copy, exact: true })).toBeVisible();

      const { scrollWidth, clientWidth } = await box
        .locator("pre")
        .evaluate((pre) => ({ scrollWidth: pre.scrollWidth, clientWidth: pre.clientWidth }));

      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    }),
  );
}

async function jumpMenuOnAPhone(page: Page): Promise<void> {
  const rail = page.getByRole("navigation", { name: SETTINGS.sectionsLabel, exact: true });
  const links = rail.getByRole("link");
  const jump = rail.getByRole("button", { name: SETTINGS.jumpLabel, exact: true });

  await expect(jump).toBeVisible();
  await expect(links.first()).toBeHidden();
  await expectTarget(jump);
  await jump.click();
  await expect(jump).toHaveAttribute("aria-expanded", "true");
  await expect(links.first()).toBeVisible();
  await Promise.all((await links.all()).map((link) => expectTarget(link)));
  await page.keyboard.press("Escape");
  await expect(links.first()).toBeHidden();
  await expect(jump).toBeFocused();
  await jump.click();
  await links.filter({ hasText: /^Backup$/u }).click();
  await expect(links.first()).toBeHidden();
  await expect(sectionHeading(page, EXPORT_TEXT.sectionTitle)).toBeFocused();
  await expectNoSidewaysScroll(page);
}

export async function railFlow(page: Page): Promise<void> {
  await page.goto("/settings");
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeVisible();

  const rail = page.getByRole("navigation", { name: SETTINGS.sectionsLabel, exact: true });
  const links = rail.getByRole("link");
  const obsidian = links.filter({ hasText: /^Obsidian$/u });

  await expect(links).toHaveCount(SECTION_COUNT);
  await expect(links.first()).toHaveAttribute("aria-current", "location");
  await expect(rail.getByRole("button", { name: SETTINGS.jumpLabel })).toBeHidden();
  await expect(page.getByRole("link", { name: "Back to Settings" })).toHaveCount(0);
  expect((await links.first().boundingBox())?.width).toBeGreaterThanOrEqual(RAIL_WIDTH_PX);

  await expectScopesAndStates(page);
  await expectCommandsWrap(page);
  await obsidian.click();
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeFocused();
  await expect(obsidian).toHaveAttribute("aria-current", "location");
  await expect(links.first()).not.toHaveAttribute("aria-current", "location");
  await atPhoneWidth(page, () => jumpMenuOnAPhone(page));
  await page.goto("/settings/obsidian");
  await expect(page).toHaveURL(/\/settings#obsidian$/u);
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeFocused();
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeInViewport();
}
