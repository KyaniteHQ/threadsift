import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { LIBRARY_PATH, withFilters } from "../web/src/address.ts";
import { NO_FILTERS } from "../web/src/filters.ts";
import {
  MARK_LABELS,
  OTHER_VERSION,
  VIEWS_LABEL,
  VIEW_NAMES,
  emptyViewText,
  markTroubleText,
  wholeLibraryLabel,
} from "../web/src/reading-text.ts";
import { rowOf } from "./address-items.ts";
import { heldAnswer, heldGet, listReads } from "./held-reads.ts";
import { itemStatus, markedElsewhere, savedItem } from "./saved-item.ts";
import { asDemoVisitor, messages } from "./screen-checks.ts";

const LISTED = {
  url: "https://marks.invalid/listed",
  page: { markdown: "A page the owner marks in the list.", title: "Dotwork in the list" },
};

const ALONE = { ...NO_FILTERS, q: "dotwork" };

const LISTED_ALONE = withFilters(LIBRARY_PATH, ALONE);

const markOf = (id: number) => (url: URL) => url.pathname === `/api/items/${String(id)}/read`;

const dotOf = (page: Page, id: number) => rowOf(page, id).locator(".it-dot");

export const viewLink = (page: Page, view: keyof typeof VIEW_NAMES) =>
  page.getByRole("link", { name: VIEW_NAMES[view], exact: true });

async function readAgain(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function rowStandsStill(page: Page, id: number): Promise<void> {
  const dot = dotOf(page, id);
  const answer = heldAnswer("PUT");
  const marks = markOf(id);

  await page.goto(LISTED_ALONE);
  await expect(dot).toHaveAccessibleName(`${MARK_LABELS.read} ${LISTED.page.title}`);
  await page.route(marks, answer.hold);
  await dot.focus();
  await page.keyboard.press("Space");
  await expect(dot).toHaveAttribute("data-state", "read");
  await answer.reached;
  await answer.release();
  await page.unroute(marks);
  await expect(dot).toBeFocused();
  await expect(dot).toHaveAccessibleName(`${MARK_LABELS.unread} ${LISTED.page.title}`);
  expect((await itemStatus(page.request, id)).readToEnd, "the stored mark").toBe(true);
  await readAgain(page);
  await expect(rowOf(page, id)).toHaveCount(0);
  await expect(page.getByText(emptyViewText(ALONE))).toBeVisible();
  await page.getByRole("link", { name: wholeLibraryLabel(ALONE), exact: true }).click();
  await expect(page).toHaveURL(/\?view=all&q=dotwork$/u);
  await expect(dot).toHaveAttribute("data-state", "read");
  await dot.click();
  await expect.poll(async () => (await itemStatus(page.request, id)).readToEnd).toBe(false);
  await viewLink(page, "to-read").click();
  await expect(dot).toHaveAttribute("data-state", "unread");
}

async function markFails(page: Page, id: number): Promise<void> {
  const dot = dotOf(page, id);
  const { title } = LISTED.page;
  const marks = markOf(id);

  await page.route(marks, (route) => route.abort());
  await dot.click();
  await expect(messages(page)).toContainText([markTroubleText("unanswered", title)]);
  await expect(dot).toHaveAttribute("data-state", "unread");
  await page.unroute(marks);
  await page.route(marks, (route) => route.fulfill({ status: 404, body: "Not found" }));
  await dot.click();
  await expect(messages(page)).toContainText([OTHER_VERSION.text]);
  await messages(page).getByRole("button", { name: OTHER_VERSION.reload, exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(messages(page)).toHaveCount(0);
  await expect(dot).toHaveAttribute("data-state", "unread");
  await page.unroute(marks);
}

async function twoBrowsersMark(page: Page, id: number): Promise<void> {
  await markedElsewhere(page.request, id, true);
  await dotOf(page, id).click();
  await expect(messages(page)).toContainText([markTroubleText("not-marked", LISTED.page.title)]);
  await expect(dotOf(page, id)).toHaveAttribute("data-state", "read");
  await dotOf(page, id).click();
  await expect(messages(page)).toHaveCount(0);
  await expect.poll(async () => (await itemStatus(page.request, id)).readToEnd).toBe(false);
}

const furtherPage = (url: URL) => listReads(url) && url.searchParams.has("cursor");

const toTheListEnd = (page: Page) =>
  page.locator(".list").evaluate((list) => {
    list.scrollTop = list.scrollHeight;
  });

async function markDuringShowMore(page: Page): Promise<void> {
  const next = heldGet();
  const rows = page.locator("article.it");

  await page.route(furtherPage, next.hold);
  await page.goto("/");
  const id = Number(await rows.first().getAttribute("data-key"));
  const last = Number(await rows.last().getAttribute("data-key"));

  await toTheListEnd(page);
  await next.reached;
  await dotOf(page, id).click();
  await expect.poll(async () => (await itemStatus(page.request, id)).readToEnd).toBe(true);
  await page.unroute(furtherPage);
  next.release();
  await expect(rowOf(page, id)).toHaveCount(0);
  await toTheListEnd(page);
  await expect(rows.last()).not.toHaveAttribute("data-key", String(last));
  await expect(rowOf(page, id)).toHaveCount(0);
}

async function demoVisitorSeesAll(page: Page, id: number): Promise<void> {
  await markedElsewhere(page.request, id, true);
  const asOwner = await asDemoVisitor(page);
  const asked: Array<string> = [];

  page.on("request", (request) => {
    asked.push(new URL(request.url()).pathname);
  });
  await page.goto(LISTED_ALONE);
  await expect(rowOf(page, id)).toBeVisible();
  await expect(page.getByRole("navigation", { name: VIEWS_LABEL, exact: true })).toHaveCount(0);
  await expect(page.locator(".it-dot")).toHaveCount(0);
  await page.goto("/");
  await expect(page.locator("article.it").first()).toBeVisible();
  expect(asked, "a Demo visitor's requests").not.toContain("/api/shelf");
  await asOwner();
}

export async function marksInTheList(page: Page): Promise<void> {
  const id = await savedItem(page.request, LISTED);

  await test.step("the dot marks an Item from the keyboard before the answer, its row stands still until the next read, and Search all items leads to it", () =>
    rowStandsStill(page, id));
  await test.step("a mark without an answer and a mark that another version refuses each say so, and Escape closes the message", () =>
    markFails(page, id));
  await test.step("a mark after the opposite mark of another browser says so and shows the state of the Instance", () =>
    twoBrowsersMark(page, id));
  await test.step("an Item marked while Show more is on its way does not come back with it", () =>
    markDuringShowMore(page));
  await test.step("a Demo visitor sees every Item, with no dot, no views and no read of the shelf", () =>
    demoVisitorSeesAll(page, id));
}
