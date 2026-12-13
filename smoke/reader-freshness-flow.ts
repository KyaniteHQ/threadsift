import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import { POLL_MS } from "../web/src/poll-interval.ts";
import { RELATED } from "../web/src/reader-text.ts";
import { heldGet, listReads } from "./held-reads.ts";
import { FIRST_TEXT } from "./reader-items.ts";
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

async function pickEndsDuringSlowRead(page: Page, source: number, done: string): Promise<void> {
  const detail = `/api/items/${String(source)}`;
  const asks: Array<string> = [];
  const asked = (request: Request): void => {
    const { pathname } = new URL(request.url());

    if (pathname === detail || pathname === `${detail}/related-pick`) asks.push(pathname);
  };
  const held = heldGet();
  const detailRead = (url: URL) => url.pathname === detail;

  page.on("request", asked);
  await page.route(detailRead, held.hold);
  try {
    await runOnDatabase(done);
    await held.reached;
    const atRead = asks.length;

    await page.clock.runFor(2 * POLL_MS);
    await page.evaluate(async () => {
      await fetch("/api/session");
    });
    expect(asks.slice(atRead), "no request while the read the pick asked for is held").toEqual([]);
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
  const titled = (title: string) => reader.locator(".rd-title", { hasText: title });
  const pick = `kind = 'related_pick' and item_id = ${String(source)}`;

  await runOnDatabase(
    `insert into jobs (kind, item_id, address, state, next_attempt_at) values ('related_pick', ${String(source)}, '${FRESH_SOURCE.url}', 'queued', ${String(Number.MAX_SAFE_INTEGER)})`,
  );
  await page.clock.install();
  await page.goto(`/items/${String(source)}`);
  await expect(titled(FRESH_SOURCE.page.title)).toBeVisible();
  await expect(reader.getByRole("heading", { name: RELATED.title, exact: true })).toHaveCount(0);
  await relatedItem(source, other, "Both explain the backup command.");
  await pickEndsDuringSlowRead(page, source, `update jobs set state = 'done' where ${pick}`);
  await expect(reader.getByRole("heading", { name: RELATED.title, exact: true })).toBeVisible();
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
