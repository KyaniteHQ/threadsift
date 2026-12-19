import { expect } from "@playwright/test";
import type { Page, Request, Response } from "@playwright/test";

import { POLL_MS } from "../web/src/poll-interval.ts";
import { RELATED, REMOVE_GROUP } from "../web/src/reader-text.ts";
import { LOAD_FAILED, RETRY_LABEL, SEARCH_LABEL } from "../web/src/text.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { libraryHeader } from "./library-header.ts";
import { keptElsewhere } from "./note-editors-flow.ts";
import { FIRST_COPY, FIRST_TEXT } from "./reader-items.ts";
import { ownUrls, relatedItem, runOnDatabase, savedItem } from "./saved-item.ts";
import { pasteLink } from "./saved-page-flow.ts";

const freshItem = (slug: string, title: string) => ({
  url: `https://reader-freshness.invalid/${slug}`,
  page: { markdown: FIRST_TEXT, title },
  digest: {
    title,
    topic: "Databases",
    tags: ["sqlite"],
    summary: "Use the online backup command.\nCheck the copy opens.",
    keyPoints: ["A plain copy can tear a page"],
  },
});

const FRESH_SOURCE = freshItem("source", "A page that gains a link while it is open");

const FRESH_OTHER = freshItem("other", "A page another tab deletes while it is open");

const FRESH_THIRD = freshItem("third", "A page a failed search leaves open");

const FRESH_KEPT = freshItem("kept", "A page a retried search still lists");

const RETRIED_WORD = "retried";

const NEW_LINK = "https://reader-freshness.invalid/pasted";

const titledIn = (page: Page, title: string) =>
  page.locator(".reader .rd-title", { hasText: title }).filter({ visible: true });

const markOf = (page: Page, highlight: number) =>
  page
    .locator(`.reader .rd-orig mark[data-highlights~="${String(highlight)}"]`)
    .filter({ visible: true });

const shownText = (page: Page) => page.locator(".reader .rd-orig .md").filter({ visible: true });

async function deletedElsewhere(page: Page, id: number): Promise<void> {
  const removed = await page.request.delete(`/api/items/${String(id)}`, {
    headers: { origin: new URL(page.url()).origin, ...(await libraryHeader(page.request)) },
  });

  expect(removed.status()).toBe(204);
}

async function settledRequests(page: Page): Promise<void> {
  await page.clock.runFor(2 * POLL_MS);
  await page.evaluate(async () => {
    await fetch("/api/session");
  });
}

function savedThenListed(page: Page, saves: (answer: Response) => boolean) {
  let saved = false;
  const answer = page.waitForResponse((received) => {
    saved ||= saves(received);

    return saved;
  });
  const reload = page.waitForRequest(
    (request) => saved && request.method() === "GET" && listReads(new URL(request.url())),
  );

  return {
    answer,
    listed: async (): Promise<void> => {
      const read = await reload;

      await (await read.response())?.finished();
    },
  };
}

async function pickEndsDuringSlowRead(
  page: Page,
  { source, highlight }: Readonly<{ source: number; highlight: number }>,
  done: string,
): Promise<void> {
  const detail = `/api/items/${String(source)}`;
  const asks: Array<string> = [];
  const asked = (request: Request): void => {
    const { pathname } = new URL(request.url());

    if (pathname === detail || pathname === `${detail}/related-pick`) asks.push(pathname);
  };
  const held = heldGet();
  const detailRead = (url: URL) => url.pathname === detail;
  const mark = markOf(page, highlight);

  page.on("request", asked);
  await page.route(detailRead, held.hold);
  try {
    await runOnDatabase(done);
    await held.reached;
    const atRead = asks.length;

    await settledRequests(page);
    expect(asks.slice(atRead), "no request while the read the pick asked for is held").toEqual([]);
    const removed = savedThenListed(
      page,
      (answer) => answer.request().method() === "DELETE" && answer.url().includes(`${detail}/`),
    );

    await mark.click();
    await page.getByRole("button", { name: REMOVE_GROUP, exact: true }).click();
    expect((await removed.answer).status(), "the Highlight removed during the read").toBe(200);
    await expect(mark).toHaveCount(0);
    await removed.listed();
    await settledRequests(page);
    expect(
      asks.slice(atRead),
      "no request after a Highlight edit and the list read that follows it",
    ).toEqual([]);
    held.release();
    await expect(page.getByRole("heading", { name: RELATED.title, exact: true })).toBeVisible();
    await expect(mark).toHaveCount(0);
    expect(asks.slice(atRead), "one read for the Highlight edit, none for the poll").toEqual([
      detail,
    ]);
  } finally {
    held.release();
    await page.unroute(detailRead, held.hold);
    page.off("request", asked);
  }
}

async function pickShowsWhileOpen(page: Page, source: number, other: number): Promise<void> {
  const pick = `kind = 'related_pick' and item_id = ${String(source)}`;
  const related = page
    .locator(".reader")
    .getByRole("heading", { name: RELATED.title, exact: true });

  await runOnDatabase(
    `insert into jobs (kind, item_id, state, next_attempt_at) values ('related_pick', ${String(source)}, 'queued', ${String(Number.MAX_SAFE_INTEGER)})`,
  );
  const highlight = await keptElsewhere(page, source, FIRST_COPY);

  await page.clock.install();
  await page.goto(`/items/${String(source)}`);
  await expect(markOf(page, highlight), "the Reader shows the detail it read").toBeVisible();
  await expect(related).toHaveCount(0);
  await relatedItem(source, other, "Both explain the backup command.");
  await pickEndsDuringSlowRead(
    page,
    { source, highlight },
    `update jobs set state = 'done' where ${pick}`,
  );
  await expect(page.locator(".reader")).toContainText(FRESH_OTHER.page.title);
}

async function shownAgainDropsDeleted(page: Page, other: number): Promise<void> {
  await page.goto(`/items/${String(other)}`);
  await expect(shownText(page)).toBeVisible();
  await deletedElsewhere(page, other);

  const held = heldGet();
  const reread = page.waitForRequest(
    (request) =>
      request.method() === "GET" &&
      new URL(request.url()).pathname === `/api/items/${String(other)}`,
  );

  await page.route(listReads, held.hold);
  try {
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await reread;
    await expect(titledIn(page, FRESH_OTHER.page.title)).toHaveCount(0);
  } finally {
    held.release();
    await page.unroute(listReads, held.hold);
  }
}

const retriedSearch = (url: URL) =>
  url.pathname === "/api/items" && url.searchParams.get("q") === RETRIED_WORD;

async function failedSearchDropsDeleted(page: Page, open: number): Promise<void> {
  const failed = page.locator(".notice-slot", { hasText: LOAD_FAILED });

  await page.goto(`/items/${String(open)}`);
  await expect(shownText(page)).toBeVisible();
  await page.route(retriedSearch, (route) => route.abort());
  try {
    await page.getByLabel(SEARCH_LABEL, { exact: true }).fill(RETRIED_WORD);
    await expect(failed).toBeVisible();
    await deletedElsewhere(page, open);
  } finally {
    await page.unroute(retriedSearch);
  }
  await failed.getByRole("button", { name: RETRY_LABEL, exact: true }).click();
  await expect(page.locator("article.it", { hasText: FRESH_KEPT.page.title })).toBeVisible();
  await expect(titledIn(page, FRESH_THIRD.page.title)).toHaveCount(0);
  await page.getByLabel(SEARCH_LABEL, { exact: true }).fill("");
}

export async function readerFreshness(page: Page): Promise<void> {
  const source = await savedItem(page.request, FRESH_SOURCE);
  const other = await savedItem(page.request, FRESH_OTHER);

  await pickShowsWhileOpen(page, source, other);
  await deletedElsewhere(page, source);
  ownUrls(page.request, [NEW_LINK]);
  await pasteLink(page, NEW_LINK);
  await expect(titledIn(page, FRESH_SOURCE.page.title)).toHaveCount(0);
  await shownAgainDropsDeleted(page, other);
  await savedItem(page.request, FRESH_KEPT);
  await failedSearchDropsDeleted(page, await savedItem(page.request, FRESH_THIRD));
}
