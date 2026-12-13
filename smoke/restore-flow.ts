import { expect } from "@playwright/test";
import type { Page, Response } from "@playwright/test";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import {
  EXPORT_DOWNLOAD_PATH,
  ExportStatusSchema,
  StartedExportSchema,
} from "../src/core/contract/export-contract.ts";
import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { RestoreStatusSchema } from "../src/core/contract/restore-contract.ts";
import {
  NOTE_KEEP_MINE,
  NOTE_REPLACED,
  NOTE_SAVE,
  NOTE_USE_NEWER,
} from "../web/src/reader-text.ts";
import { RESTORE_TEXT } from "../web/src/restore-text.ts";
import { libraryHeader } from "./library-header.ts";
import { itemDetail, itemStatus, removedItem, runOnDatabase, savedItem } from "./saved-item.ts";
import { shownText } from "./screen-checks.ts";

const EXPORTED_NOTE = "Kept in the export.";

const RESTORING_TAB_NOTE = "Saved from the tab that ran the restore, without a reload.";

const TYPED_NOTE = "Typed in a tab that read the library before the restore.";

const RESTORE_MS = 120_000;

async function exportedZip(page: Page): Promise<Buffer> {
  const headers = { origin: new URL(page.url()).origin };
  const started = await page.request.post("/api/export", { headers });

  expect(started.status(), "the start of the export").toBe(202);

  const { id } = StartedExportSchema.parse(await started.json());

  await expect
    .poll(
      async () =>
        ExportStatusSchema.parse(await (await page.request.get("/api/export")).json()).state,
      {
        timeout: RESTORE_MS,
      },
    )
    .toBe("ready");

  const zip = await (
    await page.request.get(EXPORT_DOWNLOAD_PATH.replace("{id}", String(id)))
  ).body();

  expect((await page.request.delete("/api/export", { headers })).status()).toBe(204);

  return zip;
}

async function restoredInAnotherTab(page: Page, zip: Buffer): Promise<Page> {
  const other = await page.context().newPage();
  const lostStarts: Array<string> = [];

  await other.route(
    "**/api/restore/*/start",
    async (route) => {
      lostStarts.push(route.request().url());
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await other.goto("/settings");

  const chooser = other.waitForEvent("filechooser");

  await other.getByRole("button", { name: RESTORE_TEXT.choose, exact: true }).click();
  await (await chooser).setFiles({ name: "export.zip", mimeType: "application/zip", buffer: zip });
  await expect(shownText(other, RESTORE_TEXT.failed, { exact: true })).toBeVisible();

  const [lostStart] = lostStarts;

  if (lostStart === undefined) throw new Error("the tab sent no Start");

  const started = await other.request.post(lostStart, {
    headers: { origin: new URL(other.url()).origin },
  });

  expect(
    started.status(),
    "the Start that reaches the Instance after the tab read the status",
  ).toBe(202);
  await expect(shownText(other, RESTORE_TEXT.done, { exact: true })).toBeVisible({
    timeout: RESTORE_MS,
  });

  return other;
}

async function savedNote(page: Page, text: string): Promise<Response> {
  const answer = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/note"),
  );

  await page.getByRole("textbox", { name: NOTE_TITLE, exact: true }).fill(text);
  await page.getByRole("button", { name: NOTE_SAVE, exact: true }).click();

  return answer;
}

async function savedInRestoringTab(other: Page, id: number): Promise<void> {
  await other
    .getByRole("navigation", { name: "Main pages" })
    .getByRole("link", { name: "Library", exact: true })
    .click();
  await other.locator(`.it[data-key="${String(id)}"] .it-open`).click();

  const saved = await savedNote(other, RESTORING_TAB_NOTE);

  expect(saved.status(), "the Note save from the tab that ran the restore").toBe(200);
  expect(saved.request().headers()[DATABASE_HEADER]).toBe(
    (await libraryHeader(other.request))[DATABASE_HEADER],
  );
  await other.close();
}

async function removedRestoreRow(page: Page): Promise<void> {
  const restore = RestoreStatusSchema.parse(await (await page.request.get("/api/restore")).json());

  if (restore.state !== "done") throw new Error(`the restore is ${restore.state}, not done`);
  await runOnDatabase(`delete from restores where id = ${String(restore.id)}`);
}

export async function staleTabAfterRestore(page: Page): Promise<void> {
  const id = await savedItem(page.request, {
    url: "https://example.com/guides/open-when-a-restore-ran",
    page: {
      markdown: "# Open when a restore ran\n\nThis page was open in a tab.\n",
      title: "Open when a restore ran",
    },
  });
  const noted = await page.request.put(`/api/items/${String(id)}/note`, {
    headers: await libraryHeader(page.request),
    data: { body: EXPORTED_NOTE, revision: 0 },
  });

  expect(noted.status()).toBe(200);
  await expect.poll(async () => (await itemStatus(page.request, id)).status).toBe("ready");

  const zip = await exportedZip(page);
  const note = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  await page.goto(`/items/${String(id)}`);
  await expect(note).toHaveValue(EXPORTED_NOTE);
  expect(await removedItem(page.request, id)).toBe(204);
  const other = await restoredInAnotherTab(page, zip);

  const refused = await savedNote(page, TYPED_NOTE);

  expect(refused.status(), "the Note save from the tab that read the earlier library").toBe(412);
  await expect(page.getByText(NOTE_REPLACED, { exact: true })).toBeVisible();
  await expect(note).toHaveValue(TYPED_NOTE);

  await Promise.all(
    [NOTE_SAVE, NOTE_KEEP_MINE, NOTE_USE_NEWER].map((name) =>
      expect(page.getByRole("button", { name, exact: true })).toHaveCount(0),
    ),
  );

  expect((await itemDetail(page.request, id)).note.body).toBe(EXPORTED_NOTE);
  await savedInRestoringTab(other, id);
  expect((await itemDetail(page.request, id)).note.body).toBe(RESTORING_TAB_NOTE);
  expect(await removedItem(page.request, id)).toBe(204);
  await removedRestoreRow(page);
  await page.goto("/");
}
