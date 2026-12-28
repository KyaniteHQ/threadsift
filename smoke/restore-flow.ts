import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

import { EXPORT_SLICE_BYTES } from "../src/core/contract/export-contract.ts";
import {
  ItemListResponseSchema,
  ItemPageResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { NOTE_REPLACED, NOTE_SAVE } from "../web/src/reader/reader-text.ts";
import { exportedThroughScreen, restoredThroughScreen } from "./backup-screen.ts";
import { ARTICLE_LENGTH_FILLER, itemDetail, readyItem, removedItem } from "./saved-item.ts";
import { keepParagraph } from "./saved-page-flow.ts";
import { shownText } from "./screen-checks.ts";

const LONG_PAGE_BYTES = 900_000;

const SUN = "🌞";

const LONG_PAGE = SUN.repeat(LONG_PAGE_BYTES / Buffer.byteLength(SUN));

const LONG_ITEMS = Math.ceil(EXPORT_SLICE_BYTES / LONG_PAGE_BYTES) + 1;

const SAVED_ITEMS = PAGE_SIZE + LONG_ITEMS;

const HIGHLIGHTED = "The paragraph that the owner keeps.";

const TYPED_NOTE = "Typed in a tab that read the library before the restore.";

const ownLine = (at: number): string => `Saved page ${String(at)} keeps this line of its own.`;

const itemOf = (at: number) => ({
  url: `https://example.com/restore/${String(at)}`,
  page: {
    title: `Saved page ${String(at)}`,
    markdown: `${HIGHLIGHTED}\n\n${ownLine(at)}\n\n${ARTICLE_LENGTH_FILLER}${at < PAGE_SIZE ? "" : LONG_PAGE}`,
  },
});

async function savedLibrary(request: APIRequestContext) {
  const listed = await request.get("/api/items");

  expect(listed.status()).toBe(200);

  const first = ItemListResponseSchema.parse(await listed.json());
  const found = [...first.items];
  async function collect(cursor: string | null): Promise<void> {
    if (cursor === null) return;
    const read = await request.get("/api/items", { params: { cursor } });

    expect(read.status()).toBe(200);

    const batch = ItemPageResponseSchema.parse(await read.json());
    found.push(...batch.items);
    await collect(batch.next);
  }
  await collect(first.next);

  return found
    .map(({ id, originalUrl, title }) => ({ id, originalUrl, title }))
    .toSorted((a, b) => a.id - b.id);
}

export async function exportDeleteRestore(page: Page): Promise<void> {
  const highlights = page.locator(".reader .hl-entry");
  const note = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  const ids =
    await test.step("save more than one slice of the export and one page of the library hold", () =>
      Array.from({ length: SAVED_ITEMS }, (_unused, at) => at).reduce<Promise<Array<number>>>(
        async (saved, at) => [...(await saved), await readyItem(page.request, itemOf(at))],
        Promise.resolve([]),
      ));
  const [first = 0] = ids;
  const last = ids.at(-1) ?? first;
  const textsOfBothEnds = () =>
    Promise.all([first, last].map(async (id) => (await itemDetail(page.request, id)).postText));
  await test.step("keep a Highlight", async () => {
    await page.goto(`/items/${String(first)}`);
    await keepParagraph(page, 0);
    await expect(highlights).toHaveCount(1);
  });
  const before = await savedLibrary(page.request);

  expect(before).toHaveLength(SAVED_ITEMS);

  const texts = await textsOfBothEnds();

  expect(texts[0]).toContain(ownLine(0));
  expect(texts[1]).toContain(ownLine(SAVED_ITEMS - 1));

  await page.clock.install();

  const zip = await test.step("export through the screen and download the zip", () =>
    exportedThroughScreen(page));
  await test.step("delete every Item while a tab has one open", async () => {
    await page.goto(`/items/${String(first)}`);
    await expect(note).toBeVisible();
    const removed = await Promise.all(before.map(({ id }) => removedItem(page, id)));

    expect(removed.filter((status) => status !== 204)).toEqual([]);
    expect(await savedLibrary(page.request)).toEqual([]);
  });
  const other = await page.context().newPage();

  await test.step("restore the zip in a second tab: every Item and the Highlight are back", async () => {
    await restoredThroughScreen(other, zip);
    expect(await savedLibrary(page.request)).toEqual(before);
    expect(await textsOfBothEnds(), "the text of the first and last Items").toEqual(texts);
    await other.goto(`/items/${String(first)}`);
    await expect(other.locator(".reader .hl-entry:visible")).toContainText(HIGHLIGHTED);
  });
  await test.step("the first tab, which read the earlier library, is refused", async () => {
    const answered = page.waitForResponse(
      (answer) =>
        answer.request().method() === "PUT" && new URL(answer.url()).pathname.endsWith("/note"),
    );

    await note.fill(TYPED_NOTE);
    await page.getByRole("button", { name: NOTE_SAVE, exact: true }).click();
    expect((await answered).status(), "the Note save from the first tab").toBe(412);
    await expect(shownText(page, NOTE_REPLACED, { exact: true })).toBeVisible();
    await expect(note).toHaveValue(TYPED_NOTE);
    expect((await itemDetail(page.request, first)).note.body, "the restored Note").toBeNull();
  });
  await other.close();
}
