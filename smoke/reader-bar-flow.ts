import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { OPEN_LABELS } from "../web/src/reader-text.ts";
import { addressOf } from "./address-items.ts";

const tipOf = (control: Locator): Promise<string> =>
  control.evaluate((node) => {
    const tip = getComputedStyle(node, "::after");

    return tip.display === "none" ? "" : tip.content;
  });

export async function openControlTip(page: Page, item: number): Promise<void> {
  const open = page.getByRole("link", { name: OPEN_LABELS.article, exact: true });
  const shown = expect.stringContaining(OPEN_LABELS.article);

  await page.goto(`/items/${String(item)}`);
  await expect(open.getByText(OPEN_LABELS.article)).toHaveCount(0);
  await expect.poll(() => tipOf(open)).toBe("");
  await open.hover();
  await expect.poll(() => tipOf(open)).toEqual(shown);
  await page.keyboard.press("Escape");
  await expect.poll(() => tipOf(open)).toBe("");
  await page.mouse.move(0, 400);
  await page.keyboard.press("Tab");
  await open.focus();
  await expect(open).not.toHaveCSS("outline-style", "none");
  await expect.poll(() => tipOf(open)).toEqual(shown);
  await page.keyboard.press("Escape");
  await expect.poll(() => tipOf(open)).toBe("");
  await expect(page).toHaveURL(addressOf(item));
}
