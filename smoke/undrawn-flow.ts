import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { topicPath } from "../src/core/contract/topic-path.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import { libraryHeading } from "./access-flow.ts";
import { FIRST, MERGED_TOPIC, withMergedTopic } from "./address-items.ts";
import { heldAnswer, listReads } from "./held-reads.ts";
import { afterTwoFrames } from "./reader-side-items.ts";
import { pasteLink } from "./saved-page-flow.ts";
import { atPhoneWidth, mainPages, menuEntry, openOwnerMenu } from "./screen-checks.ts";

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

async function openFromPhoneMenu(page: Page, name: string): Promise<void> {
  await openOwnerMenu(page);
  await menuEntry(page, name).click();
  await expect(heading(page, name)).toBeVisible();
}

async function pasteAnsweredOnTheIndex(page: Page): Promise<void> {
  const paste = heldAnswer("POST");

  await page.route(listReads, paste.hold);
  await page.goto("/?view=all");
  await pasteLink(page, FIRST.link);
  await paste.reached;
  await mainPages(page).getByRole("link", { name: INDEX_PAGE.masthead, exact: true }).click();
  await paste.release();
  await afterTwoFrames(page);
  await expect(page).toHaveURL(/\/topics$/u);
  await expect(heading(page, INDEX_PAGE.title)).toBeVisible();
  await page.unroute(listReads);
}

async function whileNothingIsDrawn(
  page: Page,
  by: -1 | 1,
  act: () => Promise<void>,
): Promise<void> {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.evaluate((entries) => {
    history.go(entries);
  }, by);
  await act();
  await page.clock.resume();
}

async function pasteAnsweredBeforeTheDrawing(page: Page): Promise<void> {
  const paste = heldAnswer("POST");

  await page.route(listReads, paste.hold);
  await page.goto("/log");
  await expect(heading(page, LOG_PAGE.title)).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Threadsift" }).click();
  await expect(libraryHeading(page)).toBeVisible();
  await pasteLink(page, FIRST.link);
  await paste.reached;
  await whileNothingIsDrawn(page, -1, async () => {
    await expect(page).toHaveURL(/\/log$/u);
    await paste.release();
    await expect(page.locator(".paste-card")).toBeVisible();
    await expect(page).toHaveURL(/\/log$/u);
  });
  await expect(heading(page, LOG_PAGE.title)).toBeVisible();
  await expect(page).toHaveURL(/\/log$/u);
  await page.unroute(listReads);
}

async function mergedTopicBeforeTheDrawing(page: Page): Promise<void> {
  const merged = topicPath(MERGED_TOPIC.toLowerCase());
  const survivor = topicPath(FIRST.name.toLowerCase());
  const reads = (url: URL) => url.pathname === `/api${new URL(merged, url).pathname}`;
  const topic = heldAnswer("GET");

  await page.goto(merged);
  await expect(page).toHaveURL(survivor);
  await expect(heading(page, FIRST.name)).toBeVisible();

  await page.route(reads, topic.hold);
  await page.goto(merged);
  await openFromPhoneMenu(page, LOG_PAGE.masthead);
  await page.goBack();
  await expect(page).toHaveURL(merged);
  await expect(heading(page, LOG_PAGE.title)).toHaveCount(0);
  await whileNothingIsDrawn(page, 1, async () => {
    await expect(page).toHaveURL(/\/log$/u);
    await topic.release();
    await expect(heading(page, FIRST.name)).toBeVisible();
    await expect(page).toHaveURL(/\/log$/u);
  });
  await expect(heading(page, LOG_PAGE.title)).toBeVisible();
  await expect(page).toHaveURL(/\/log$/u);
  await page.unroute(reads);
  await page.goBack();
  await expect(page).toHaveURL(survivor);
}

export async function answersBeforeTheDrawing(page: Page): Promise<void> {
  await page.clock.install();
  await atPhoneWidth(page, async () => {
    await test.step("a Paste of a known link that answers on the Index opens nothing", () =>
      pasteAnsweredOnTheIndex(page));
    await test.step("a Paste that answers after Back and before the page is drawn shows its card and changes no address", () =>
      pasteAnsweredBeforeTheDrawing(page));
    await test.step("a merged Topic that answers after Forward and before the page is drawn changes no address, and leads to the Topic it went into on its own entry", () =>
      withMergedTopic(() => mergedTopicBeforeTheDrawing(page)));
  });
}
