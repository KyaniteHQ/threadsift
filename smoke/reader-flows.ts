import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { AUTHOR_LABEL, READER_STALE, RELATED, repliesLabel } from "../web/src/reader-text.ts";
import { RETRY_LABEL } from "../web/src/text.ts";
import { refuseLater } from "./held-reads.ts";
import { expectGardenBlocks, expectReaderTextStart } from "./reader-direction.ts";
import {
  ARTICLE,
  ARTICLE_TEXT,
  FACT,
  FIRST_COPY,
  FIRST_TEXT,
  GARDEN_ITEM,
  SENTENCE,
  STALE_LINK,
  STALE_TITLE,
  STATUS_LINK,
  STATUS_POST,
  STATUS_TITLE,
  THREAD,
  THREAD_LINK,
  THREAD_TITLE,
  UNRELATED_TOPIC,
} from "./reader-items.ts";
import { readerMotion } from "./reader-motion-flow.ts";
import { heldNoteSave, heldPaste, heldSettingPick } from "./restore-hold-flow.ts";
import {
  itemDetail,
  itemStatus,
  removedItem,
  savedItem,
  savedTopicItem,
  whileRestoreHolds,
} from "./saved-item.ts";
import { pasteOutsideTheSearch, readSavedPage } from "./saved-page-flow.ts";

const HELD_ITEM_LINK = "https://example.com/guides/read-while-a-restore-holds";

const HELD_ITEM_TITLE = "A page open while a restore holds the library";

async function expectStoredAuthor(page: Page, title: string): Promise<void> {
  await page.goto("/?view=all");
  await page.locator("article.it").filter({ hasText: title }).getByRole("link").first().click();

  const meta = page.locator(".reader .rd-meta").filter({ visible: true });

  await expect(meta.locator(".rd-from")).toHaveText("@someone");
  await expect(meta).not.toContainText("oldname");
  await expect(meta).not.toContainText("x.com");
}

interface PastedCase {
  readonly topic: {
    readonly link: string;
    readonly name: string;
    readonly itemTitle: string;
    readonly summary: string;
  };
  readonly markdown: string;
  readonly sentence: string;
}

async function readerWithoutProvider(
  page: Page,
  { topic, markdown, sentence }: Readonly<PastedCase>,
): Promise<void> {
  const item = await savedTopicItem(page.request, topic, markdown, {
    tag: "backups",
    keyPoint: "No Provider is saved",
  });

  await page.goto("/?view=all");
  await page
    .locator("article.it")
    .filter({ hasText: topic.itemTitle })
    .getByRole("link")
    .first()
    .click();
  await expect(page.locator(".reader")).toContainText(sentence);
  await expect(page.getByRole("heading", { name: RELATED.title, exact: true })).toHaveCount(0);

  expect((await itemDetail(page.request, item)).related).toEqual([]);
}

async function repliesFold(reader: Locator): Promise<void> {
  const fold = reader.getByRole("button", { name: /^Replies to /u });
  const answer = reader.getByRole("paragraph").filter({ hasText: "That also works from Python." });

  await expect(answer).toBeVisible();
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(answer).toHaveCount(0);
  await expect(reader).toContainText(repliesLabel(1));
  await fold.click();
  await expect(answer).toBeVisible();
}

async function readXThread(page: Page): Promise<void> {
  await savedItem(page.request, {
    url: THREAD_LINK,
    content: JSON.stringify(THREAD),
    digest: {
      title: THREAD_TITLE,
      topic: "Databases",
      tags: ["sqlite"],
      summary: "Use the online backup command.\nCheck the copy opens.",
      keyPoints: ["A plain copy can tear a page"],
      keptComments: ["3000000000000000011", "3000000000000000012"],
    },
  });
  await page.goto("/?view=all");

  const row = page.locator("article.it").filter({ hasText: THREAD_TITLE });

  await expect(row).toContainText("3 comments, 2 kept");
  await row.getByRole("link").first().click();

  const reader = page.locator(".reader");

  await expect(reader).toContainText(FACT);
  await expect(reader.getByRole("link", { name: "@bob", exact: true })).toHaveAttribute(
    "href",
    "https://x.com/bob",
  );
  await expect(reader.locator(".cm-by")).toHaveText(AUTHOR_LABEL);
  await repliesFold(reader);
  await expect(reader).not.toContainText("Arctic Shift");
  await expectReaderTextStart(reader, "ltr");
  await expectStoredAuthor(page, THREAD_TITLE);

  const garden = await savedItem(page.request, GARDEN_ITEM);
  await page.goto(`/items/${String(garden)}`);
  await expectReaderTextStart(reader, "rtl");
  await expectGardenBlocks(reader);

  await savedItem(page.request, {
    url: STATUS_LINK,
    content: JSON.stringify(STATUS_POST),
    digest: {
      title: STATUS_TITLE,
      topic: "Databases",
      tags: ["sqlite"],
      summary: "The backup command copies pages while the app writes.",
      keyPoints: ["Writers wait only for the page being copied"],
    },
  });
  await expectStoredAuthor(page, STATUS_TITLE);
}

async function retryStaleReader(page: Page): Promise<void> {
  const id = await savedItem(page.request, {
    url: STALE_LINK,
    page: { markdown: FIRST_TEXT, title: STALE_TITLE },
  });
  const reader = page.locator(".reader");

  await page.goto(`/items/${String(id)}`);
  await expect(reader).toContainText(FIRST_COPY);

  const detail = (url: URL) => url.pathname === `/api/items/${String(id)}`;
  const reads: Array<string> = [];

  page.on("request", (request) => {
    if (request.method() === "GET" && detail(new URL(request.url()))) reads.push(request.url());
  });
  await page.route(detail, refuseLater);

  const refreshed = await page.request.post("/api/items", {
    data: {
      url: STALE_LINK,
      page: { markdown: FIRST_TEXT.replaceAll("first", "later"), title: STALE_TITLE },
    },
  });

  expect(refreshed.ok()).toBe(true);
  await expect.poll(async () => (await itemStatus(page.request, id)).status).toBe("ready");

  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

  const staleLine = reader.locator(".rd-notice").filter({ hasText: READER_STALE });
  const retry = staleLine.getByRole("button", { name: RETRY_LABEL });

  await expect(retry).toBeVisible();

  const reread = page.waitForRequest((request) => detail(new URL(request.url())));

  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await reread;
  await expect(retry).toBeVisible();

  const before = reads.length;

  await retry.click();
  await expect(retry).toHaveAttribute("aria-busy", "true");
  await retry.click({ force: true });
  await expect(retry).not.toHaveAttribute("aria-busy", "true");
  await expect(reader).toContainText(FIRST_COPY);
  expect(reads.length - before).toBe(1);

  await page.unroute(detail, refuseLater);
  expect(await removedItem(page.request, id)).toBe(204);
  await retry.click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.locator("article.it").filter({ hasText: STALE_TITLE })).toHaveCount(0);
}

export async function refusedWhileRestoreHolds(page: Page): Promise<void> {
  const id = await savedItem(page.request, {
    url: HELD_ITEM_LINK,
    page: { markdown: FIRST_TEXT, title: HELD_ITEM_TITLE },
  });

  await page.goto(`/items/${String(id)}`);
  await expect(page.locator(".reader")).toContainText(FIRST_COPY);
  await whileRestoreHolds(async () => {
    await heldNoteSave(page);
    await heldPaste(page);
    await heldSettingPick(page);
  });
  await page.goto("/?view=all");
}

export async function readerScenario(page: Page): Promise<void> {
  await test.step("save an X thread and read its Kept replies", () => readXThread(page));
  await test.step("keep an earlier copy in the Reader through a failed Try again, ignore a second press while it reads, and close the Reader when the Item is gone", () =>
    retryStaleReader(page));
  await test.step("save a page through the API and read its text in the Reader", () =>
    readSavedPage(page, ARTICLE));
  await test.step("paste a known link while a search finds nothing: the Item opens and closing it leads to the empty results, and a Note saved without the searched word takes its Item out of the results, also when the owner closed the Reader before the save answered", () =>
    pasteOutsideTheSearch(page, ARTICLE));
  await test.step("open a row: the row grows into the Reader, the back control and Back run it back into the same row, and reduced motion cross-fades in place", () =>
    readerMotion(page));
  await test.step("a Pasted Item with a Digest and no Provider shows no Related Items section", () =>
    readerWithoutProvider(page, {
      topic: UNRELATED_TOPIC,
      markdown: ARTICLE_TEXT,
      sentence: SENTENCE,
    }));
}
