import { expect } from "@playwright/test";
import type { Page, Response } from "@playwright/test";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import {
  EXPORT_DOWNLOAD_PATH,
  ExportStatusSchema,
  StartedExportSchema,
} from "../src/core/contract/export-contract.ts";
import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import {
  RestoreStatusSchema,
  StartedRestoreSchema,
} from "../src/core/contract/restore-contract.ts";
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

interface RestoreRun {
  id: number | null;
  read: Promise<void>;
}

async function registered(run: RestoreRun, response: Response): Promise<void> {
  run.id = StartedRestoreSchema.parse(await response.json()).id;
}

function watchedRestore(other: Page): RestoreRun {
  const run: RestoreRun = { id: null, read: Promise.resolve() };

  other.on("response", (response) => {
    const created =
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/restore" &&
      response.status() === 201;

    if (!created) return;

    run.read = registered(run, response).catch(() => {});
  });

  return run;
}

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

async function restoredInAnotherTab(other: Page, zip: Buffer): Promise<void> {
  await other.goto("/settings");

  const chooser = other.waitForEvent("filechooser");

  await other.getByRole("button", { name: RESTORE_TEXT.choose, exact: true }).click();
  await (await chooser).setFiles({ name: "export.zip", mimeType: "application/zip", buffer: zip });
  await expect(shownText(other, RESTORE_TEXT.done, { exact: true })).toBeVisible({
    timeout: RESTORE_MS,
  });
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
}

async function removedRestore(page: Page, id: number): Promise<void> {
  await expect
    .poll(
      async () =>
        RestoreStatusSchema.parse(await (await page.request.get("/api/restore")).json()).state,
      { timeout: RESTORE_MS },
    )
    .not.toMatch(/^(?:running|cancelling)$/u);
  await runOnDatabase(`delete from restores where id = ${String(id)}`);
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

  const other = await page.context().newPage();
  const run = watchedRestore(other);

  try {
    await restoredInAnotherTab(other, zip);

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
  } finally {
    await run.read;
    await other.close();
    if (run.id !== null) await removedRestore(page, run.id);
  }

  await page.goto("/");
}
