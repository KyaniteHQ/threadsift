import { setTimeout as sleep } from "node:timers/promises";

import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import {
  RestoreStatusSchema,
  StartedRestoreSchema,
} from "../src/core/contract/restore-contract.ts";
import { reportFailure, withCleanup } from "../src/core/kernel/failure-log.ts";
import { RESTORE_TEXT, uploadingLabel } from "../web/src/restore-text.ts";
import { heldAnswer } from "./held-reads.ts";
import { runOnDatabase } from "./saved-item.ts";
import { goToSetting, shownText } from "./screen-checks.ts";

export const RESTORE_MS = 120_000;

const RESTORE_START_ANSWER_MS = 30_000;

type RestoreStart = Promise<Array<PromiseSettledResult<number | null>>>;

async function startedRestoreId(request: Request): Promise<number | null> {
  const response = await request.response();

  if (response === null || response.status() !== 201) return null;

  return StartedRestoreSchema.parse(await response.json()).id;
}

function watchedRestoreStarts(other: Page): Array<RestoreStart> {
  const starts: Array<RestoreStart> = [];

  other.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/restore") {
      starts.push(Promise.allSettled([startedRestoreId(request)]));
    }
  });

  return starts;
}

async function unanswered(signal: AbortSignal): Promise<never> {
  await sleep(RESTORE_START_ANSWER_MS, undefined, { signal });

  throw new Error(`a restore start was not answered within ${String(RESTORE_START_ANSWER_MS)} ms`);
}

async function startedRestoreIds(starts: ReadonlyArray<RestoreStart>): Promise<Array<number>> {
  const stop = new AbortController();
  const settled = await Promise.race([Promise.all(starts), unanswered(stop.signal)]).finally(() => {
    stop.abort();
  });
  const failures: Array<unknown> = [];
  const ids: Array<number> = [];

  for (const outcome of settled.flat()) {
    if (outcome.status === "rejected") failures.push(outcome.reason);
    else if (outcome.value !== null) ids.push(outcome.value);
  }

  if (failures.length > 0) throw new AggregateError(failures, "a restore start could not be read");

  return ids;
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

async function cleanupStep(failures: Array<unknown>, step: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    reportFailure({ event: "smoke-restore-cleanup-step-failed", fields: { step } }, error);
    failures.push(error);
  }
}

async function closedAndRemoved(page: Page, other: Page, starts: ReadonlyArray<RestoreStart>) {
  const failures: Array<unknown> = [];
  const ids: Array<number> = [];

  await cleanupStep(failures, "read-restore-start", async () => {
    ids.push(...(await startedRestoreIds(starts)));
  });
  await cleanupStep(failures, "close-page", () => other.close());

  await Promise.all(
    ids.map((id) => cleanupStep(failures, "remove-restore", () => removedRestore(page, id))),
  );

  if (failures.length > 0) {
    throw new AggregateError(failures, "the restore smoke left a cleanup undone");
  }
}

export async function withRestoreTab(
  page: Page,
  run: (other: Page) => Promise<void>,
): Promise<void> {
  const other = await page.context().newPage();
  const starts = watchedRestoreStarts(other);

  await withCleanup(
    { event: "smoke-restore-cleanup-failed", fields: {} },
    () => run(other),
    () => closedAndRemoved(page, other, starts),
  );
}

export async function restoredInAnotherTab(other: Page, zip: Buffer): Promise<void> {
  const part = heldAnswer("PUT");
  const chooser = other.waitForEvent("filechooser");

  await other.goto("/settings/backup");
  await other.route("**/api/restore/*/parts/*", part.hold);

  await other.getByRole("button", { name: RESTORE_TEXT.choose, exact: true }).click();
  await (await chooser).setFiles({ name: "export.zip", mimeType: "application/zip", buffer: zip });
  await part.reached;
  await goToSetting(other, "look");
  await goToSetting(other, "backup");
  await expect(shownText(other, uploadingLabel(0, 1), { exact: true })).toBeVisible();
  await goToSetting(other, "github");
  await part.release();
  await expect(other.locator("#backup").getByText(RESTORE_TEXT.done).first()).toBeAttached({
    timeout: RESTORE_MS,
  });
  await goToSetting(other, "backup");
  await expect(shownText(other, RESTORE_TEXT.done, { exact: true })).toBeVisible({
    timeout: RESTORE_MS,
  });
}
