import { expect } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";

import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { LOG_CHANGES, LOG_PAGE } from "../web/src/log-text.ts";
import { DELETE_CONFIRM, DELETE_LABEL } from "../web/src/reader-text.ts";
import { dayLabel } from "../web/src/saved-label.ts";
import { LOAD_MORE, RETRY_LABEL } from "../web/src/text.ts";
import { savedItem } from "./saved-item.ts";
import {
  atPhoneWidth,
  expectNoSidewaysScroll,
  expectTarget,
  openFromMenu,
} from "./screen-checks.ts";

const LINES_PER_FILLER = 2;

const FILLERS = Math.ceil((PAGE_SIZE + 1) / LINES_PER_FILLER);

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
  digest: Readonly<{ title: string; topic: string; tags: ReadonlyArray<string> }>,
): Promise<number> =>
  savedItem(page.request, {
    url: link,
    page: { markdown: MARKDOWN, title: digest.title },
    digest: { ...digest, summary: "A short summary.", keyPoints: ["One point"] },
  });

const rows = (page: Page) => page.locator(".lg-row");

async function expectLine(
  row: Locator,
  line: Readonly<{ change: string; subject: string }>,
): Promise<void> {
  await expect(row.locator(".lg-change")).toHaveText(line.change);
  await expect(row.getByRole("link")).toHaveText(line.subject);
}

async function openLogFromMasthead(page: Page): Promise<void> {
  await openFromMenu(page, LOG_PAGE.masthead);
  await expect(page).toHaveURL(/\/log$/u);
  await expect(page).toHaveTitle("Log, Threadsift");
}

export async function logFlow(page: Page): Promise<void> {
  const id = await save(page, LOGGED.link, {
    title: LONG_TITLE,
    topic: LOGGED.topic,
    tags: LOGGED.tags,
  });

  const saved = LogPageSchema.parse(await (await page.request.get("/api/log")).json()).entries[0];

  await openLogFromMasthead(page);

  const today = page.locator(".lg-day").first();

  await expect(today.getByRole("heading", { level: 2 })).toHaveText(
    dayLabel(saved?.at ?? 0, Date.now()),
  );
  await expectLine(today.locator(".lg-row").first(), {
    change: LOG_CHANGES.ingest,
    subject: LONG_TITLE,
  });
  await expectLine(rows(page).nth(1), { change: LOG_CHANGES.topic, subject: LOGGED.topic });

  const subject = today.locator(".lg-row").first().getByRole("link");

  await expect(subject).toHaveCSS("text-decoration-line", "none");
  await subject.hover();
  await expect(subject).toHaveCSS("text-decoration-line", "underline");

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: LOG_PAGE.title, exact: true }),
  ).toBeVisible();
  await expect(rows(page).first().locator(".lg-change")).toHaveText(LOG_CHANGES.ingest);

  await rows(page).first().getByRole("link", { name: LONG_TITLE }).click();
  await expect(page).toHaveURL(new RegExp(`/items/${String(id)}$`, "u"));
  await expect(page).toHaveTitle(`${LONG_TITLE}, Threadsift`);
  await expect(page.locator("head > title")).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveTitle("Log, Threadsift");
  await expect(page.locator("head > title")).toHaveCount(1);
  await expect(page).toHaveURL(/\/log$/u);
  await rows(page).nth(1).getByRole("link", { name: LOGGED.topic, exact: true }).click();
  await expect(page).toHaveURL(/\/topics\/the%20log%20smoke%20topic$/u);

  await atPhoneWidth(page, async () => {
    await page.goto("/log");
    await expect(rows(page).first().locator(".lg-change")).toHaveText(LOG_CHANGES.ingest);
    await expectNoSidewaysScroll(page);
    await expectTarget(rows(page).first());

    await save(page, SHORT.link, { title: SHORT.name, topic: SHORT.name, tags: [] });
    await page.goto("/log");
    await expectLine(rows(page).first(), { change: LOG_CHANGES.ingest, subject: SHORT.name });
    await expectTarget(rows(page).first());
  });

  await expectSlashAddresses(page, id);
  await deleteAndReload(page, id);
}

async function expectSlashAddresses(page: Page, id: number): Promise<void> {
  await page.goto("/log/");
  await expect(
    page.getByRole("heading", { level: 1, name: LOG_PAGE.title, exact: true }),
  ).toBeVisible();

  await page.goto(`/items/${String(id)}/`);
  await expect(page).toHaveURL(new RegExp(`/items/${String(id)}$`, "u"));
  await expect(page).toHaveTitle(`${LONG_TITLE}, Threadsift`);
  await expect(page.locator("head > title")).toHaveCount(1);
  await expect(page.getByRole("button", { name: DELETE_LABEL, exact: true })).toBeVisible();
}

async function deleteAndReload(page: Page, id: number): Promise<void> {
  await page.goto(`/items/${String(id)}`);
  await page.getByRole("button", { name: DELETE_LABEL, exact: true }).click();
  await page.getByRole("button", { name: DELETE_CONFIRM, exact: true }).click();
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
  await page.getByRole("button", { name: LOAD_MORE, exact: true }).click();
  await expect(page.getByText(LOG_PAGE.loadMoreFailed, { exact: true })).toBeVisible();
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await page.context().setOffline(false);
  await page.getByRole("button", { name: RETRY_LABEL, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(PAGE_SIZE)).toBeVisible();
  await expect(rows(page).nth(PAGE_SIZE).getByRole("link").first()).toBeFocused();
}

const ZONE = "America/St_Johns";

const TIMES = ["2009-11-01T03:40:00Z", "2009-11-01T02:40:00Z", "2009-11-01T02:30:30Z"];

const STEPPED_BACK = LogPageSchema.parse({
  startedAt: Date.parse(TIMES[2] ?? ""),
  next: null,
  entries: TIMES.map((time, index) => ({
    id: TIMES.length - index,
    at: Date.parse(time),
    action: "topic",
    topic: { key: `stepped-${String(index)}`, name: `Stepped back ${String(index)}` },
  })),
});

export async function logDaysAcrossMidnight(page: Page, browser: Browser): Promise<void> {
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
    timezoneId: ZONE,
  });

  try {
    const zoned = await context.newPage();

    await zoned.route("**/api/log*", (route) => route.fulfill({ json: STEPPED_BACK }));
    await zoned.goto("/log");
    await expect(zoned.locator(".lg-row")).toHaveCount(TIMES.length);
    await expect(zoned.locator(".lg-day")).toHaveCount(2);
    await expect(zoned.locator(".lg-day h2")).toHaveText(["Nov 1, 2009", "Oct 31, 2009"]);
    await expect(zoned.locator(".lg-day").first().locator(".lg-row")).toHaveCount(2);
  } finally {
    await context.close();
  }
}
