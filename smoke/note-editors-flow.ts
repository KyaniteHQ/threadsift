import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { SIDE_VIEWPORT, afterTwoFrames, noteField } from "./reader-side-items.ts";
import { itemDetail } from "./saved-item.ts";

export async function newerNoteReadAgain(page: Page, id: number): Promise<void> {
  const address = `/items/${String(id)}`;
  const opened = page.context().waitForEvent("page");

  await page.evaluate((path) => {
    window.open(path);
  }, address);

  const other = await opened;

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
      headers: { origin: new URL(page.url()).origin },
    });

    expect(put.status(), "a Note saved in another browser").toBe(200);

    const reread = other.waitForResponse(
      (answer) => new URL(answer.url()).pathname === `/api/${address.slice(1)}`,
    );

    await Promise.all(
      [page, other].map((shown) =>
        shown.evaluate(() => {
          document.dispatchEvent(new Event("visibilitychange"));
        }),
      ),
    );

    await expect(noteField(page), "a clean editor shows the newer Note").toHaveValue(newer);
    await reread;
    await expect(noteField(other), "an editor with unsaved text keeps it").toHaveValue(unsaved);
    await noteField(other).fill(note.body ?? "");
    await afterTwoFrames(other);
  } finally {
    await other.close();
  }
}
