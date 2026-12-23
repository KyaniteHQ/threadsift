import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { SCOPES } from "../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { AI_TEXT } from "../web/src/ai-text.ts";
import { pixelsOf } from "../web/src/css-length.ts";
import { EXPORT_TEXT } from "../web/src/export-text.ts";
import { OBSIDIAN_TEXT } from "../web/src/obsidian-text.ts";
import { BOT_STATES, X_TEXT } from "../web/src/x-text.ts";
import { heldGet } from "./held-reads.ts";
import { atPhoneWidth, atViewport, expectNoSidewaysScroll, expectTarget } from "./screen-checks.ts";

const SECTION_COUNT = 12;

const SHORT_WINDOW = { width: 844, height: 390 };

const SHORT_PHONE = { width: 700, height: 330 };

const sectionHeading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 2, name, exact: true });

const railOf = (page: Page) =>
  page.getByRole("navigation", { name: SETTINGS.sectionsLabel, exact: true });

const railLink = (page: Page, name: string) =>
  railOf(page).locator("a", { hasText: new RegExp(`^${name}$`, "u") });

const jumpOf = (page: Page) =>
  railOf(page).getByRole("button", { name: SETTINGS.jumpLabel, exact: true });

export const expectFirstSectionCurrent = (page: Page): Promise<void> =>
  expect(railOf(page).locator("a").first()).toHaveAttribute("aria-current", "location");

export const expectCurrentSection = (page: Page, name: string): Promise<void> =>
  expect(railLink(page, name)).toHaveAttribute("aria-current", "location");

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

const copyButton = (box: Locator) => box.getByRole("button", { name: /^(Copy|Copied)$/u });

export async function expectCommandsFit(page: Page): Promise<void> {
  await expect(page.locator(".cmd-box").first()).toBeVisible();

  const boxes = await page.locator(".cmd-box").all();

  await Promise.all(
    boxes.map(async (box) => {
      await expect(copyButton(box)).toBeVisible();

      const { scrollWidth, clientWidth } = await box
        .locator("pre")
        .evaluate((pre) => ({ scrollWidth: pre.scrollWidth, clientWidth: pre.clientWidth }));

      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    }),
  );
}

export async function expectCopy(page: Page, box: Locator, text: string): Promise<void> {
  const { origin } = new URL(page.url());
  const output = box.locator("output");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await copyButton(box).click();
  await expect(output).toHaveText(SETTINGS.copied);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);

  await page.context().clearPermissions();
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await copyButton(box).click();
  await expect(box.getByText(SETTINGS.commandCopyFailed, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(text);
}

async function expectJumpMenuCloses(page: Page): Promise<void> {
  const jump = jumpOf(page);
  const links = railOf(page).getByRole("link");

  await jump.click();
  await expect(jump).toHaveAttribute("aria-expanded", "true");
  await page.mouse.click(2, 600);
  await expect(jump).toHaveAttribute("aria-expanded", "false");

  await jump.click();
  await links.last().focus();
  await page.keyboard.press("Tab");
  await expect(jump).toHaveAttribute("aria-expanded", "false");
  await expect(railOf(page).locator(":focus")).toHaveCount(0);

  await jump.click();
  await links.filter({ hasText: /^AI$/u }).click({ modifiers: ["Control"] });
  await expect(jump).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#ai-title")).not.toBeFocused();
  await Promise.all(
    page
      .context()
      .pages()
      .filter((other) => other !== page)
      .map((other) => other.close()),
  );
  await jump.click();
  await expect(jump).toHaveAttribute("aria-expanded", "false");
}

async function jumpMenuOnAPhone(page: Page): Promise<void> {
  const links = railOf(page).getByRole("link");
  const jump = jumpOf(page);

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
  await expectJumpMenuCloses(page);
  await jump.click();
  await links.filter({ hasText: /^Backup$/u }).click();
  await expect(links.first()).toBeHidden();
  await expect(sectionHeading(page, EXPORT_TEXT.sectionTitle)).toBeFocused();
  await expectNoSidewaysScroll(page);
}

async function jumpMenuClosesWhenTheWindowGrows(page: Page): Promise<void> {
  const jump = jumpOf(page);

  await jump.click();
  await expect(jump).toHaveAttribute("aria-expanded", "true");
  await atViewport(page, { width: 1000, height: 800 }, async () => {
    await expect(jump).toBeHidden();
  });
  await expect(jump).toHaveAttribute("aria-expanded", "false");
}

async function jumpTo(page: Page, name: string): Promise<void> {
  if (await jumpOf(page).isVisible()) await jumpOf(page).click();

  await railLink(page, name).click();
  await expectCurrentSection(page, name);
}

async function expectJumpsMarkTheirSection(page: Page): Promise<void> {
  await expectFirstSectionCurrent(page);
  await jumpTo(page, "GitHub token");
  await jumpTo(page, "Backup");
  await jumpTo(page, "AI");
}

async function onAShortWindow(page: Page): Promise<void> {
  await atViewport(page, SHORT_WINDOW, async () => {
    await page.goto("/settings");
    await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeVisible();
    await expectJumpsMarkTheirSection(page);
    await railLink(page, "Backup").scrollIntoViewIfNeeded();
    await expect(railLink(page, "Backup")).toBeInViewport({ ratio: 1 });
  });
  await atViewport(page, SHORT_PHONE, async () => {
    await page.goto("/settings");
    await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeVisible();
    await expectJumpsMarkTheirSection(page);
  });
}

async function addressesOpenTheirSection(page: Page): Promise<void> {
  await page.goto("/settings/obsidian");
  await expect(page).toHaveURL(/\/settings#obsidian$/u);
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeFocused();
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeInViewport();
  await page.goto("/settings/obsidian#tokens");
  await expect(page).toHaveURL(/\/settings#tokens$/u);
  await expect(sectionHeading(page, SETTINGS.tokensTitle)).toBeFocused();
}

async function aRailLinkPressedWhileLoading(page: Page): Promise<void> {
  const obsidian = heldGet();
  const path = "**/api/settings/obsidian";
  const backup = sectionHeading(page, EXPORT_TEXT.sectionTitle);
  const top = () => backup.evaluate((node) => node.getBoundingClientRect().top);
  let before: number;
  await page.route(path, obsidian.hold);
  try {
    await page.goto("/settings");
    await expect(page.getByRole("combobox", { name: AI_TEXT.provider, exact: true })).toBeEnabled();
    await railLink(page, "Backup").click();
    await expect(backup).toBeFocused();
    await obsidian.reached;
    before = await top();
  } finally {
    obsidian.release();
    await page.unroute(path, obsidian.hold);
  }
  await expect(page.locator("#obsidian form")).toBeVisible();
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await expect(backup).toBeFocused();
  await expectCurrentSection(page, EXPORT_TEXT.sectionTitle);
}

export async function railFlow(page: Page): Promise<void> {
  await page.goto("/settings");
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeVisible();

  const links = railOf(page).getByRole("link");
  const obsidian = railLink(page, "Obsidian");

  await expect(links).toHaveCount(SECTION_COUNT);
  await expectFirstSectionCurrent(page);
  await expect(jumpOf(page)).toBeHidden();

  const railWidth = await page.evaluate(() => ({
    token: getComputedStyle(document.documentElement).getPropertyValue("--settings-rail"),
    box: document.querySelector(".st-rail")?.getBoundingClientRect().width,
  }));

  expect(railWidth.box).toBe(pixelsOf(railWidth.token));

  await expectScopesAndStates(page);
  await obsidian.click();
  await expect(sectionHeading(page, OBSIDIAN_TEXT.title)).toBeFocused();
  await expectCurrentSection(page, "Obsidian");
  await expect(links.first()).not.toHaveAttribute("aria-current", "location");
  await atPhoneWidth(page, async () => {
    await jumpMenuOnAPhone(page);
    await jumpMenuClosesWhenTheWindowGrows(page);
  });
  await addressesOpenTheirSection(page);
  await aRailLinkPressedWhileLoading(page);
  await onAShortWindow(page);
}
