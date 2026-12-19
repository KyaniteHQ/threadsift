import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { codePointCount } from "../src/core/contract/code-points.ts";
import { selectorAt } from "../src/core/contract/highlight-anchor.ts";
import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { NOTE_CHANGED, NOTE_SAVE } from "../web/src/reader-text.ts";
import { libraryHeader } from "./library-header.ts";
import { SIDE_VIEWPORT, afterTwoFrames, noteField } from "./reader-side-items.ts";
import { itemDetail } from "./saved-item.ts";

const ownerWrite = async (page: Page) => ({
  origin: new URL(page.url()).origin,
  ...(await libraryHeader(page.request)),
});

export async function keptElsewhere(page: Page, id: number, passage: string): Promise<number> {
  await expect.poll(async () => (await itemDetail(page.request, id)).postText).not.toBeNull();

  const detail = await itemDetail(page.request, id);

  if (detail.postText === null) throw new Error("the Item holds no post text");

  const text = projectText(detail.postText);
  const start = text.lastIndexOf(passage);

  expect(start).toBeGreaterThanOrEqual(0);

  const kept = await page.request.post(`/api/items/${String(id)}/highlights`, {
    data: {
      target: { kind: "post" },
      revision: detail.highlights.revisions.post,
      selector: selectorAt(text, codePointCount(text, start), codePointCount(passage)),
    },
    headers: await ownerWrite(page),
  });

  expect(kept.status(), "a Highlight kept in another browser").toBe(201);

  return HighlightResponseSchema.parse(await kept.json()).highlight.id;
}

async function shownAgain(pages: ReadonlyArray<Page>): Promise<void> {
  await Promise.all(
    pages.map((shown) =>
      shown.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      }),
    ),
  );
}

export async function newerNoteReadAgain(page: Page, id: number): Promise<void> {
  const address = `/items/${String(id)}`;
  const opened = page.context().waitForEvent("page");

  await page.evaluate((path) => {
    window.open(path);
  }, address);

  const other = await opened;
  let highlight: number | null = null;

  try {
    await other.setViewportSize(SIDE_VIEWPORT);

    const { note } = await itemDetail(page.request, id);
    const unsaved = "Text the second Reader has not saved.";
    const newer = "A Note saved in another browser.";

    await expect(noteField(page)).toHaveValue(note.body ?? "");
    await noteField(other).fill(unsaved);
    await afterTwoFrames(other);

    const put = await page.request.put(`/api/items/${String(id)}/note`, {
      data: { body: newer, revision: note.revision },
      headers: await ownerWrite(page),
    });

    expect(put.status(), "a Note saved in another browser").toBe(200);
    highlight = await keptElsewhere(page, id, "Detail 3");
    await shownAgain([page, other]);

    await expect(noteField(page), "a clean editor shows the newer Note").toHaveValue(newer);
    await expect(
      other.locator(`.rd-orig mark[data-highlights~="${String(highlight)}"]`),
      "the second Reader shows what it read again",
    ).toBeVisible();
    await expect(noteField(other), "an editor with unsaved text keeps it").toHaveValue(unsaved);
    await other.getByRole("button", { name: NOTE_SAVE, exact: true }).click();
    await expect(
      other.getByText(NOTE_CHANGED, { exact: true }),
      "its save meets the newer Note",
    ).toBeVisible();
  } finally {
    await other.close();
  }

  const removed = await page.request.delete(
    `/api/items/${String(id)}/highlights/${String(highlight)}`,
    { headers: await ownerWrite(page) },
  );

  expect(removed.status(), "the Highlight the check kept").toBe(200);
  await shownAgain([page]);
}
