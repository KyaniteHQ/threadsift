import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { deletionText } from "../web/src/delete-text.ts";
import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { addressOf, backControl } from "./address-items.ts";
import { askToDelete } from "./delete-presses.ts";
import { keptElsewhere } from "./note-editors-flow.ts";
import { reader } from "./reader-side-items.ts";
import { removedItem, savedItem } from "./saved-item.ts";
import { messages } from "./screen-checks.ts";

const BACK_TO_THE_FIRST_READING = -5;

const TO_THE_TOP = "Back to the top";

const TWICE_KEPT = {
  url: "https://example.com/addresses/twice-kept",
  page: {
    markdown: [
      "The first kept passage opens the page.",
      ...Array.from(
        { length: 12 },
        () => "A page needs a few paragraphs between two kept passages.",
      ),
      "The second kept passage closes it.[^1]",
      `[${TO_THE_TOP}](#)`,
      "[^1]: The footnote that a reading passes through.",
    ].join("\n\n"),
    title: "A page with two Highlights",
  },
};

export async function highlightsGetTheFocusBack(page: Page): Promise<void> {
  const item = await savedItem(page.request, TWICE_KEPT);

  await page.goto("/highlights");

  const first = await keptElsewhere(page, item, "The first kept passage");
  const second = await keptElsewhere(page, item, "The second kept passage");
  const linkTo = (highlight: number) =>
    page
      .locator(`.hp-entry a[href="/items/${String(item)}?highlight=${String(highlight)}"]`)
      .first();

  await page.reload();
  await linkTo(first).click();
  await expect(page).toHaveURL(addressOf(item, String.raw`\?highlight=${String(first)}`));
  await backControl(page).click();
  await expect(linkTo(first)).toBeFocused();
  await linkTo(second).click();
  await expect(page).toHaveURL(addressOf(item, String.raw`\?highlight=${String(second)}`));
  await reader(page).locator("[data-footnote-ref]").click();
  await reader(page).getByRole("link", { name: TO_THE_TOP, exact: true }).click();
  await expect(page).toHaveURL(addressOf(item, String.raw`\?highlight=${String(second)}`));
  await expect(backControl(page)).toHaveAccessibleName(HIGHLIGHTS_PAGE.title);
  await backControl(page).click();
  await expect(linkTo(second)).toBeFocused();
  await page.evaluate((entries) => {
    history.go(entries);
  }, BACK_TO_THE_FIRST_READING);
  await expect(page).toHaveURL(addressOf(item, String.raw`\?highlight=${String(first)}`));
  await backControl(page).click();
  await expect(linkTo(first)).toBeFocused();

  const search = page.getByRole("searchbox");

  await search.pressSequentially("second kept");
  await expect(page).toHaveURL(/\/highlights\?q=second/u);
  await expect(linkTo(first)).toHaveCount(0);
  await expect(search).toBeFocused();
  await search.fill("");

  await linkTo(first).click();
  await expect(page.locator(".reader mark").first()).toBeFocused();
  await askToDelete(page);
  await expect(page).toHaveURL(/\/highlights$/u);
  await expect(
    page.getByRole("heading", { level: 1, name: HIGHLIGHTS_PAGE.title, exact: true }),
  ).toBeFocused();
  await expect(messages(page)).toContainText([deletionText("waiting", TWICE_KEPT.page.title)]);
  await expect(linkTo(second)).toHaveCount(0);
  expect(await removedItem(page.request, item)).toBe(204);
}
