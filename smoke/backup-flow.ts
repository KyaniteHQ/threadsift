import { readFile } from "node:fs/promises";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";

import { EXPORT_SLICE_ITEMS, ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import {
  ItemListResponseSchema,
  ItemPageResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { PAGE_SIZE } from "../src/core/contract/paging.ts";
import { EXPORT_TEXT, changedItemsLabel, oversizeLabel } from "../web/src/export-text.ts";
import { runOnDatabase, savedItem } from "./saved-item.ts";
import { expectFitsPhone, openInstanceSettings, shownText } from "./screen-checks.ts";
import { readStoredZip } from "./zip-read.ts";

const EXPORT_WAIT_MS = 90_000;

const CHANGED_AFTER = 2;

const OVERSIZED_ENTRIES = 10_000_000;

const ManifestSchema = z.object({
  format: z.number().int(),
  tables: z.record(z.string(), z.object({ files: z.array(z.string()), rows: z.number().int() })),
});

const section = (page: Page) =>
  page.getByRole("region", { name: EXPORT_TEXT.sectionTitle, exact: true });

const sectionButton = (page: Page, name: string) =>
  section(page).getByRole("button", { name, exact: true });

async function fillPastPageSize(page: Page): Promise<void> {
  const read = await page.request.get("/api/items");
  const { counts } = ItemListResponseSchema.parse(await read.json());
  const missing = Math.max(0, PAGE_SIZE + 1 - counts.total);

  await Promise.all(
    Array.from({ length: missing }, (_, at) =>
      savedItem(page.request, {
        url: `https://example.com/backup-filler-${String(at)}`,
        page: { title: `Backup filler ${String(at)}`, markdown: "A short note for the Backup." },
      }),
    ),
  );
}

async function savedItemIds(page: Page): Promise<ReadonlyArray<number>> {
  const read = await page.request.get("/api/items");
  const first = ItemListResponseSchema.parse(await read.json());
  expect(first.next, "the library list has a second page").not.toBeNull();
  const ids = first.items.map(({ id }) => id);
  async function collect(next: string | null): Promise<void> {
    if (next === null) return;
    const response = await page.request.get("/api/items", { params: { cursor: next } });
    const batch = ItemPageResponseSchema.parse(await response.json());
    ids.push(...batch.items.map(({ id }) => id));
    await collect(batch.next);
  }
  await collect(first.next);
  expect(ids).toHaveLength(first.counts.total);
  return ids.toSorted((a, b) => a - b);
}

const RowIdSchema = z.object({ id: z.number().int() });

function rowIds(bytes: Uint8Array | undefined): ReadonlyArray<number> {
  return new TextDecoder()
    .decode(bytes)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => RowIdSchema.parse(JSON.parse(line)).id);
}

async function downloadedZip(page: Page): Promise<ReadonlyMap<string, Uint8Array>> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    section(page).getByRole("link", { name: EXPORT_TEXT.download, exact: true }).click(),
  ]);

  expect(download.suggestedFilename()).toMatch(/^threadsift-\d{4}-\d{2}-\d{2}\.zip$/u);

  return readStoredZip(await readFile(await download.path()));
}

function expectManifestNamesItems(
  zip: ReadonlyMap<string, Uint8Array>,
  itemIds: ReadonlyArray<number>,
): void {
  const manifestName = [...zip.keys()].find((name) => name.endsWith("/threadsift.json"));

  expect(manifestName).toMatch(/^threadsift-\d{4}-\d{2}-\d{2}\/threadsift\.json$/u);

  const manifest = ManifestSchema.parse(
    JSON.parse(new TextDecoder().decode(zip.get(manifestName ?? ""))),
  );

  const items = manifest.tables["items"];
  const root = manifestName?.slice(0, -"threadsift.json".length) ?? "";

  expect(items?.rows).toBe(itemIds.length);

  const ids = (items?.files ?? []).flatMap((file) => rowIds(zip.get(`${root}${file}`)));

  expect(ids.toSorted((a, b) => a - b)).toEqual(itemIds);
}

async function readyStatus(page: Page) {
  const read = await page.request.get("/api/export");
  const status = ExportStatusSchema.parse(await read.json());

  if (status.state !== "ready") throw new Error(`The export is ${status.state}, not ready`);

  return status;
}

async function expectWarnings(page: Page): Promise<void> {
  const { id, zipBytes } = await readyStatus(page);
  const warnings = [changedItemsLabel(CHANGED_AFTER), oversizeLabel(OVERSIZED_ENTRIES, zipBytes)];
  const shown = warnings.map((warning) => shownText(section(page), warning ?? "", { exact: true }));

  expect(warnings).not.toContain(null);
  await runOnDatabase(
    `update exports set state = 'running', entries = ${String(OVERSIZED_ENTRIES)}, tally = json_set(tally, '$.replaced.changedAfter', ${String(CHANGED_AFTER)}) where id = ${String(id)}`,
  );
  await page.reload();
  await expect(shownText(section(page), EXPORT_TEXT.running)).toBeVisible();
  await runOnDatabase(`update exports set state = 'ready' where id = ${String(id)}`);
  await expect(section(page).locator("output").filter({ hasText: EXPORT_TEXT.ready })).toHaveText(
    [EXPORT_TEXT.ready, ...warnings].join(" "),
    { timeout: EXPORT_WAIT_MS },
  );
  await Promise.all(shown.map((warning) => expect(warning).toHaveAttribute("aria-hidden", "true")));

  await page.reload();
  expect(await readyStatus(page)).toMatchObject({
    entries: OVERSIZED_ENTRIES,
    changedAfter: CHANGED_AFTER,
  });
  await Promise.all(shown.map((warning) => expect(warning).toBeVisible()));
  await Promise.all(shown.map((warning) => expect(warning).not.toHaveAttribute("aria-hidden")));
  await expect(section(page).locator("output").filter({ hasText: EXPORT_TEXT.ready })).toHaveCount(
    0,
  );
  await expect(
    section(page).getByRole("link", { name: EXPORT_TEXT.download, exact: true }),
  ).toBeVisible();
}

export async function backupFlow(page: Page): Promise<void> {
  await fillPastPageSize(page);
  const itemIds = await savedItemIds(page);

  expect(itemIds.length).toBeGreaterThan(Math.max(PAGE_SIZE, EXPORT_SLICE_ITEMS));

  await openInstanceSettings(page);
  await expect(
    page.getByRole("heading", { name: EXPORT_TEXT.sectionTitle, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(EXPORT_TEXT.caution)).toBeVisible();
  await expect(sectionButton(page, EXPORT_TEXT.start)).toBeVisible();

  await sectionButton(page, EXPORT_TEXT.start).click();
  await expect(shownText(section(page), EXPORT_TEXT.ready)).toBeVisible({
    timeout: EXPORT_WAIT_MS,
  });
  await expect(sectionButton(page, EXPORT_TEXT.remove)).toBeVisible();

  await page.reload();
  await expect(shownText(section(page), EXPORT_TEXT.ready)).toBeVisible();

  expectManifestNamesItems(await downloadedZip(page), itemIds);

  await expectWarnings(page);
  await expectFitsPhone(page);

  await sectionButton(page, EXPORT_TEXT.remove).click();
  await expect(sectionButton(page, EXPORT_TEXT.start)).toBeVisible();
  await expect(section(page).getByText(EXPORT_TEXT.ready)).toHaveCount(0);
}
