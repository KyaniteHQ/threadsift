import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { STORAGE_KEY } from "../design/system/settings.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { libraryHeader } from "./library-header.ts";
import {
  itemDetail,
  itemStatus,
  relatedItem,
  runOnDatabase,
  savedItem,
  savedTopicItem,
} from "./saved-item.ts";

export const NOTE_WORD = "wayfinder";

const MARKDOWN = Array.from(
  { length: 6 },
  () =>
    "An address names a page, so the page can be opened again from it, in the same tab after a reload or in another tab a week later.",
).join("\n\n");

export const FIRST = {
  link: "https://example.com/addresses/first",
  name: "Addresses smoke topic",
  itemTitle: "Where the reading starts",
  summary: "The first page links to a second.\nBoth lead back.",
};

export const SECOND = {
  link: "https://example.com/addresses/second",
  name: FIRST.name,
  itemTitle: "Where the reading goes on",
  summary: "The second page was reached from the first.\nIt leads back to the same place.",
};

export const MERGED_TOPIC = "Addresses merged away";

export async function withMergedTopic(act: () => Promise<void>): Promise<void> {
  await runOnDatabase(
    `insert into pins (kind, from_key, from_name, into_topic_id, created_at) select 'topic-merge', '${MERGED_TOPIC.toLowerCase()}', '${MERGED_TOPIC}', id, ${String(Date.now())} from topics where key = '${FIRST.name.toLowerCase()}'`,
  );

  try {
    await act();
  } finally {
    await runOnDatabase(`delete from pins where from_key = '${MERGED_TOPIC.toLowerCase()}'`);
  }
}

export interface AddressItems {
  readonly first: number;
  readonly second: number;
  readonly shared: number;
}

const linkTo = (name: string) => ({
  url: `https://example.com/addresses/${name}`,
  page: { markdown: MARKDOWN, title: `Address page ${name}` },
});

const digestHeld = (page: Page, id: number): Promise<void> =>
  expect
    .poll(async () => (await itemStatus(page.request, id)).digestTopic, "the Topic of the Digest")
    .toBe(FIRST.name);

export async function addressItems(page: Page): Promise<AddressItems> {
  const extras = { tag: "addresses", keyPoint: "Back leads to the start" };
  const first = await savedTopicItem(page.request, FIRST, MARKDOWN, extras);
  const second = await savedTopicItem(page.request, SECOND, MARKDOWN, extras);

  await Promise.all([first, second].map((id) => digestHeld(page, id)));

  await relatedItem(first, second, "The second page goes on from the first.");

  const { note } = await itemDetail(page.request, first);

  await page.request.put(`/api/items/${String(first)}/note`, {
    headers: await libraryHeader(page.request),
    data: { body: `Read the ${NOTE_WORD} first.`, revision: note.revision },
  });

  await Promise.all(
    Array.from({ length: PAGE_SIZE }, (_unused, at) =>
      savedItem(page.request, linkTo(`filler-${String(at)}`)),
    ),
  );

  await page.evaluate(
    ([name, value]) => {
      localStorage.setItem(name, value);
    },
    [STORAGE_KEY, JSON.stringify({ layout: "list", sort: "saved-oldest" })] as const,
  );

  return { first, second, shared: await savedItem(page.request, linkTo("shared")) };
}

export const LAST_TITLE = "Address page last";

export const savedLast = (page: Page): Promise<number> => savedItem(page.request, linkTo("last"));

export const LIBRARY = /:\d+\/$/u;

export const backControl = (page: Page) => page.locator(".rd-back");

export const rows = (page: Page) => page.locator("article.it");

export const rowOf = (page: Page, id: number) =>
  page.locator(`article.it[data-key="${String(id)}"]`);

export const addressOf = (id: number, search = ""): RegExp =>
  new RegExp(`/items/${String(id)}${search}$`, "u");

export async function openFirstRow(page: Page): Promise<void> {
  await rows(page).first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/items\/\d+$/u);
  await expect(backControl(page)).toBeVisible();
}
