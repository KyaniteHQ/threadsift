import { type Locator, type Page, expect } from "@playwright/test";

import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { localDate } from "../web/src/log-date.ts";
import { LOG_CHANGES, LOG_PAGE } from "../web/src/log-text.ts";
import { DELETE_CONFIRM, DELETE_LABEL } from "../web/src/reader-text.ts";
import { LOAD_MORE, RETRY_LABEL } from "../web/src/text.ts";
import { topicLinkLabel } from "../web/src/topic-text.ts";
import { savedItem } from "./saved-item.ts";
import {
  atPhoneWidth,
  expectNoSidewaysScroll,
  expectTarget,
  openFromMasthead,
} from "./screen-checks.ts";

const LINES_PER_FILLER = 2;

const FILLERS = Math.ceil((PAGE_SIZE + 1) / LINES_PER_FILLER);

const TIME = /^\d{2}:\d{2}$/u;

const MARKDOWN = Array.from(
  { length: 6 },
  () =>
    "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.",
).join("\n\n");

const LONG_TITLE =
  "A title that keeps going so the line has to wrap at the width of a phone and never scrolls sideways, with one very long word: " +
  "supercalifragilisticexpialidocious".repeat(2);

const SHORT = { link: "https://example.com/guides/ai", name: "AI" };

const LOGGED = {
  link: "https://example.com/guides/the-log",
  topic: "The Log smoke topic",
  tags: ["alpha-beta", "pneumonoultramicroscopicsilicovolcanoconiosis".repeat(2), "delta-epsilon"],
};

const save = (
  page: Page,
  link: string,
  digest: Readonly<{ title: string; topic: string; tags: readonly string[] }>,
): Promise<number> =>
  savedItem(page.request, {
    url: link,
    page: { markdown: MARKDOWN, title: digest.title },
    digest: { ...digest, summary: "A short summary.", keyPoints: ["One point"] },
  });

const rows = (page: Page) => page.locator("tr.lg-row");

async function expectCells(
  row: Locator,
  cells: Readonly<{ change: string; subject: string; details: readonly string[] }>,
): Promise<void> {
  await expect(row.locator(".lg-time")).toHaveText(TIME);
  await expect(row.locator(".lg-change")).toHaveText(cells.change);
  await expect(row.locator(".lg-subject")).toHaveText(cells.subject);
  await expect(row.locator(".lg-details")).toHaveText(cells.details.join(""));
}

async function openLogFromMasthead(page: Page): Promise<void> {
  await openFromMasthead(page, LOG_PAGE.masthead);
  await expect(page).toHaveURL(/\/log$/u);
  await expect(page).toHaveTitle("Log, Threadsift");
}

async function expectTargets(row: Locator): Promise<void> {
  const links = await row.getByRole("link").all();

  expect(links).toHaveLength(2);
  await Promise.all(links.map((link) => expectTarget(link)));
}

export async function logFlow(page: Page): Promise<void> {
  const id = await save(page, LOGGED.link, {
    title: LONG_TITLE,
    topic: LOGGED.topic,
    tags: LOGGED.tags,
  });

  await openLogFromMasthead(page);

  const today = page.locator("tbody").first();

  await expect(today.locator(".lg-day h3")).toHaveText(localDate(Date.now()));
  await expectCells(today.locator("tr.lg-row").first(), {
    change: LOG_CHANGES.ingest,
    subject: LONG_TITLE,
    details: [LOGGED.topic, ...LOGGED.tags],
  });
  await expectCells(rows(page).nth(1), {
    change: LOG_CHANGES.topic,
    subject: LOGGED.topic,
    details: [],
  });

  const subject = today.locator("tr.lg-row").first().locator(".lg-subject a");

  await expect(subject).toHaveCSS("text-decoration-line", "none");
  await subject.hover();
  await expect(subject).toHaveCSS("text-decoration-line", "underline");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: LOG_PAGE.title })).toBeVisible();
  await expect(rows(page).first().locator(".lg-change")).toHaveText(LOG_CHANGES.ingest);

  await rows(page).first().getByRole("link", { name: LONG_TITLE }).click();
  await expect(page).toHaveURL(new RegExp(`/items/${String(id)}$`, "u"));
  await page.goBack();
  await expect(page).toHaveURL(/\/log$/u);
  await rows(page)
    .nth(1)
    .getByRole("link", { name: topicLinkLabel(LOGGED.topic) })
    .click();
  await expect(page).toHaveURL(/\/topics\/the%20log%20smoke%20topic$/u);

  await atPhoneWidth(page, async () => {
    await page.goto("/log");
    await expect(rows(page).first().locator(".lg-change")).toHaveText(LOG_CHANGES.ingest);
    await expectNoSidewaysScroll(page);
    await expectTargets(rows(page).first());

    await save(page, SHORT.link, { title: SHORT.name, topic: SHORT.name, tags: [] });
    await page.goto("/log");
    await expectCells(rows(page).first(), {
      change: LOG_CHANGES.ingest,
      subject: SHORT.name,
      details: [SHORT.name],
    });
    await expectTargets(rows(page).first());
  });

  await expectSlashAddresses(page, id);
  await deleteAndReload(page, id);
}

async function expectSlashAddresses(page: Page, id: number): Promise<void> {
  await page.goto("/log/");
  await expect(page.getByRole("heading", { level: 1, name: LOG_PAGE.title })).toBeVisible();

  await page.goto(`/items/${String(id)}/`);
  await expect(page).toHaveURL(new RegExp(`/items/${String(id)}/$`, "u"));
  await expect(page).toHaveTitle(`${LONG_TITLE}, Threadsift`);
  await expect(page.getByRole("button", { name: DELETE_LABEL, exact: true })).toBeVisible();
}

async function deleteAndReload(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);
  await page.getByRole("button", { name: DELETE_LABEL, exact: true }).click();
  await page.getByRole("button", { name: DELETE_CONFIRM }).click();
  await expect(page).not.toHaveURL(new RegExp(`/items/${String(id)}$`, "u"));
  await page.goto("/log");
  await expect(
    rows(page).filter({ hasText: LOG_CHANGES.topic }).filter({ hasText: LOGGED.topic }),
  ).toHaveCount(1);
  await expect(rows(page).filter({ hasText: LONG_TITLE })).toHaveCount(0);
}

export async function failedLoadMore(page: Page): Promise<void> {
  await Promise.all(
    Array.from({ length: FILLERS }, (_, at) =>
      save(page, `https://example.com/guides/log-filler-${String(at)}`, {
        title: `Log filler ${String(at)}`,
        topic: `Log filler topic ${String(at)}`,
        tags: [],
      }),
    ),
  );

  await expect
    .poll(async () => {
      const answer = await page.request.get("/api/log");

      return LogPageSchema.parse(await answer.json()).next;
    })
    .not.toBeNull();

  await page.goto("/log");
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await page.context().setOffline(true);
  await page.getByRole("button", { name: LOAD_MORE }).click();
  await expect(page.getByText(LOG_PAGE.loadMoreFailed)).toBeVisible();
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await page.context().setOffline(false);
  await page.getByRole("button", { name: RETRY_LABEL }).focus();
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(PAGE_SIZE)).toBeVisible();
  await expect(rows(page).nth(PAGE_SIZE).getByRole("link").first()).toBeFocused();
}
