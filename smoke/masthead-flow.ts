import { type Page, expect } from "@playwright/test";

import { LAYOUT } from "../design/system/settings-table.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { EXPORT_TEXT } from "../web/src/export-text.ts";
import { OWNER_ENTRIES } from "../web/src/owner-entries.ts";
import { INSTANCE_LABEL, signedInLine } from "../web/src/text.ts";
import { atPhoneWidth, openOwnerMenu } from "./screen-checks.ts";

async function openSectionFromMenu(page: Page, entry: string): Promise<void> {
  await openOwnerMenu(page);
  await page.getByRole("dialog").getByRole("link", { name: entry, exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: entry, exact: true })).toBeInViewport();
}

async function instanceMenu(page: Page): Promise<void> {
  const host = new URL(page.url()).host;

  await page.goto("/");

  const button = page.getByRole("banner").getByRole("button", { name: INSTANCE_LABEL });

  await expect(button).toHaveText(INSTANCE_LABEL);
  await expect(page.getByRole("banner")).not.toContainText(host);
  await openOwnerMenu(page);

  const menu = page.getByRole("dialog");

  await expect(menu.getByText(signedInLine(host), { exact: true })).toBeVisible();
  await expect(menu.locator(".om-row")).toHaveText([
    ...OWNER_ENTRIES.map(({ label }) => label),
    SETTINGS.signOut,
  ]);
  await page.keyboard.press("Escape");
  await openSectionFromMenu(page, SETTINGS.tokensTitle);
  await openSectionFromMenu(page, EXPORT_TEXT.sectionTitle);
}

const tipOf = (page: Page, label: string) =>
  page
    .getByRole("radio", { name: label, exact: true })
    .locator("..")
    .evaluate((element) => getComputedStyle(element, "::after").display);

async function layoutToggle(page: Page): Promise<void> {
  await page.goto("/");

  const group = page.getByRole("radiogroup", { name: LAYOUT.label, exact: true });
  const list = LAYOUT.options[0].label;
  const grid = LAYOUT.options[1].label;
  const words = group.locator(".lay-w");

  await expect(words).toHaveText([list, grid]);
  await expect(words.first()).toBeVisible();
  await atPhoneWidth(page, async () => {
    await page.goto("/");
    await expect(words.first()).toBeHidden();
    await expect(group.getByRole("radio", { name: grid, exact: true })).toBeVisible();
    expect(await tipOf(page, grid)).toBe("none");
    await group.getByRole("radio", { name: grid, exact: true }).locator("..").hover();
    expect(await tipOf(page, grid)).toBe("block");
    await page.keyboard.press("Escape");
    expect(await tipOf(page, grid)).toBe("none");
  });
  await page.goto("/");
  await group.getByRole("radio", { name: grid, exact: true }).check();
  await expect(page.locator(".app")).toHaveAttribute("data-layout", "grid");
  await group.getByRole("radio", { name: list, exact: true }).check();
  await expect(page.locator(".app")).toHaveAttribute("data-layout", "list");
}

export async function mastheadFlow(page: Page): Promise<void> {
  await instanceMenu(page);
  await layoutToggle(page);
}
