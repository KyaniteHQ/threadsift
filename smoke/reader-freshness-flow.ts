import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import { POLL_MS } from "../web/src/poll-interval.ts";
import { RELATED, REMOVE_GROUP } from "../web/src/reader-text.ts";
import { heldGet, listReads } from "./held-reads.ts";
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

const NEW_LINK = "https://reader-freshness.invalid/pasted";

async function deletedElsewhere(page: Page, id: number): Promise<void> {
  const removed = await page.request.delete(`/api/items/${String(id)}`, {
    headers: { origin: new URL(page.url()).origin },
  });

  expect(removed.status()).toBe(204);
}

async function settledRequests(page: Page): Promise<void> {
  await page.clock.runFor(2 * POLL_MS);
  await page.evaluate(async () => {
    await fetch("/api/session");
  });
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
  const mark = page
    .locator(`.reader .rd-orig mark[data-highlights~="${String(highlight)}"]`)
    .filter({ visible: true });

  page.on("request", asked);
  await page.route(detailRead, held.hold);
  try {
    await runOnDatabase(done);
    await held.reached;
    const atRead = asks.length;

    await settledRequests(page);
    expect(asks.slice(atRead), "no request while the read the pick asked for is held").toEqual([]);
    const removed = page.waitForResponse(
      (answer) => answer.request().method() === "DELETE" && answer.url().includes(`${detail}/`),
    );

    await mark.click();
    await page.getByRole("button", { name: REMOVE_GROUP, exact: true }).click();
    expect((await removed).status(), "the Highlight removed during the read").toBe(204);
    await expect(mark).toHaveCount(0);
    await settledRequests(page);
    expect(asks.slice(atRead), "no request after a Highlight edit either").toEqual([]);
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

export async function readerFreshness(page: Page): Promise<void> {
  const source = await savedItem(page.request, FRESH_SOURCE);
  const other = await savedItem(page.request, FRESH_OTHER);
  const reader = page.locator(".reader");
  const titled = (title: string) =>
    reader.locator(".rd-title", { hasText: title }).filter({ visible: true });
  const pick = `kind = 'related_pick' and item_id = ${String(source)}`;

  await runOnDatabase(
    `insert into jobs (kind, item_id, address, state, next_attempt_at) values ('related_pick', ${String(source)}, '${FRESH_SOURCE.url}', 'queued', ${String(Number.MAX_SAFE_INTEGER)})`,
  );
  const highlight = await keptElsewhere(page, source, FIRST_COPY);

  await page.clock.install();
  await page.goto(`/items/${String(source)}`);
  await expect(titled(FRESH_SOURCE.page.title)).toBeVisible();
  await expect(reader.getByRole("heading", { name: RELATED.title, exact: true })).toHaveCount(0);
  await relatedItem(source, other, "Both explain the backup command.");
  await pickEndsDuringSlowRead(
    page,
    { source, highlight },
    `update jobs set state = 'done' where ${pick}`,
  );
  await expect(reader).toContainText(FRESH_OTHER.page.title);

  await deletedElsewhere(page, source);
  ownUrls(page.request, [NEW_LINK]);
  await pasteLink(page, NEW_LINK);
  await expect(titled(FRESH_SOURCE.page.title)).toHaveCount(0);

  await page.goto(`/items/${String(other)}`);
  await expect(titled(FRESH_OTHER.page.title)).toBeVisible();
  await deletedElsewhere(page, other);

  const held = heldGet();

  await page.route(listReads, held.hold);
  try {
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(titled(FRESH_OTHER.page.title)).toHaveCount(0);
  } finally {
    held.release();
    await page.unroute(listReads, held.hold);
  }
}
