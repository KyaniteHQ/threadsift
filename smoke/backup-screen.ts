import { readFile } from "node:fs/promises";

import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { settingPath } from "../web/src/base/address.ts";
import { POLL_MS } from "../web/src/base/poll-interval.ts";
import { EXPORT_TEXT } from "../web/src/settings/export-text.ts";
import { RESTORE_TEXT } from "../web/src/settings/restore-text.ts";
import { setting, shownText } from "./screen-checks.ts";

const JOB_WAIT_MS = 90_000;

const ANSWER_WAIT_MS = 250;

async function shownAfterJob(page: Page, shown: Locator): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(POLL_MS);
    await expect(shown).toBeAttached({ timeout: ANSWER_WAIT_MS });
  }).toPass({ timeout: JOB_WAIT_MS, intervals: [0] });
}

export async function exportedThroughScreen(page: Page): Promise<Buffer> {
  await page.goto(settingPath("backup"));

  const section = setting(page, "backup");
  const button = (name: string) => section.getByRole("button", { name, exact: true });

  await button(EXPORT_TEXT.start).click();
  await shownAfterJob(page, shownText(section, EXPORT_TEXT.ready));
  await expect(shownText(section, EXPORT_TEXT.ready)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    section.getByRole("link", { name: EXPORT_TEXT.download, exact: true }).click(),
  ]);
  const zip = await readFile(await download.path());

  await button(EXPORT_TEXT.remove).click();
  await expect(button(EXPORT_TEXT.start)).toBeVisible();

  return zip;
}

export async function restoredThroughScreen(page: Page, zip: Buffer): Promise<void> {
  await page.goto(settingPath("backup"));

  const chooser = page.waitForEvent("filechooser");

  await page.getByRole("button", { name: RESTORE_TEXT.choose, exact: true }).click();
  await (await chooser).setFiles({ name: "export.zip", mimeType: "application/zip", buffer: zip });
  await shownAfterJob(page, setting(page, "backup").getByText(RESTORE_TEXT.done).first());
}
