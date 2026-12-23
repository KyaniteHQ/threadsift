import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { OPEN_LABELS } from "../web/src/reader-text.ts";
import { addressOf } from "./address-items.ts";

export async function openControlTip(page: Page, item: number): Promise<void> {
  const open = page.getByRole("link", { name: OPEN_LABELS.article, exact: true });
  const tip = page.getByText(OPEN_LABELS.article, { exact: true });

  await page.goto(`/items/${String(item)}`);
  await expect(open).toBeVisible();
  await expect(tip).toHaveCount(0);
  await open.hover();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await page.mouse.move(0, 400);
  await page.keyboard.press("Tab");
  await open.focus();
  await expect(open).not.toHaveCSS("outline-style", "none");
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await expect(page).toHaveURL(addressOf(item));
}
