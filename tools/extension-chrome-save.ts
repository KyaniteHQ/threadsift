import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { errors } from "@playwright/test";
import type { BrowserContext, Locator, Page, Worker } from "@playwright/test";
import { z } from "zod";

import { hostPattern } from "../extension/lib/instance-origin.ts";
import { TEXT } from "../extension/lib/text.ts";
import { shownUrl } from "../src/core/contract/link-place.ts";
import { withCleanup } from "../src/core/kernel/failure-log.ts";
import {
  STEP_MS,
  launchWithExtension,
  startedWorker,
  stopWorker,
  within,
} from "./extension-chrome-check.ts";
import { followOtherPages } from "./extension-chrome-settings.ts";
import { ARTICLE_HOST, startSaveTarget } from "./extension-save-target.ts";
import type { SaveTarget } from "./extension-save-target.ts";
import type { Resources } from "./sample-instance/resources.ts";

const DAY_MS = 86_400_000;
const BUDGET_SEQUENCE_MS = 240_000;

const ManifestFieldsSchema = z.record(z.string(), z.unknown());

class SaveCheckFailed extends Error {}

type Tab = Readonly<
  Pick<Page, "bringToFront" | "evaluate" | "getByLabel" | "getByRole" | "goto" | "locator">
>;

interface Browser {
  readonly context: Readonly<Pick<BrowserContext, "browser" | "off" | "on">>;
  readonly worker: Readonly<Pick<Worker, "evaluate" | "url">>;
  readonly tab: Tab;
}

interface SaveStep {
  readonly path: string;
  readonly popups: number;
  readonly step: string;
  readonly expected: string;
}

function grantedCopy(folder: string, work: string, target: Readonly<SaveTarget>): string {
  const copy = join(work, "granted-extension");
  const manifestFile = join(copy, "manifest.json");

  cpSync(folder, copy, { recursive: true });

  const manifest = ManifestFieldsSchema.parse(JSON.parse(readFileSync(manifestFile, "utf8")));

  const granted = [target.base, target.address("/")].map((address) => hostPattern(address));

  writeFileSync(manifestFile, JSON.stringify({ ...manifest, host_permissions: granted }));

  return copy;
}

async function expectText(
  status: Readonly<Pick<Locator, "filter" | "textContent">>,
  step: string,
  expected: string,
): Promise<void> {
  await status
    .filter({ hasText: /\S/u })
    .filter({ hasNotText: TEXT.saving })
    .waitFor({ timeout: STEP_MS })
    .catch((error: unknown) => {
      if (!(error instanceof errors.TimeoutError)) throw error;

      throw new SaveCheckFailed(`${step} showed no result within ${String(STEP_MS)} ms`, {
        cause: error,
      });
    });

  const shown = (await status.textContent()) ?? "";

  if (shown !== expected) throw new SaveCheckFailed(`${step} showed "${shown}", not "${expected}"`);

  process.stdout.write(`${step}: "${shown}"\n`);
}

async function configure(
  { worker, tab }: Readonly<Browser>,
  target: Readonly<SaveTarget>,
): Promise<void> {
  const save = tab.getByRole("button", { name: TEXT.saveSettings, exact: true, disabled: false });

  await tab.goto(new URL("options.html", worker.url()).href, { timeout: STEP_MS });
  await save.waitFor({ timeout: STEP_MS });
  await tab.getByLabel(TEXT.addressLabel, { exact: true }).fill(target.base);
  await tab.getByLabel(TEXT.tokenLabel, { exact: true }).fill(target.token);
  await save.click();
  await expectText(tab.locator("#settings-result"), "Save settings", TEXT.checkWorks);
}

async function openPopups(
  { context, worker }: Readonly<Browser>,
  count: number,
): Promise<ReadonlyArray<Page>> {
  const url = new URL("popup.html", worker.url()).href;
  const opened: Array<Page> = [];
  const allOpened = new Promise<ReadonlyArray<Page>>((resolve) => {
    context.on("page", function collect(page) {
      opened.push(page);

      if (opened.length < count) return;

      context.off("page", collect);
      resolve(opened);
    });
  });

  await within("chrome.tabs.create", () =>
    worker.evaluate(
      `Promise.all(Array.from({ length: ${String(count)} }, () => chrome.tabs.create({ url: ${JSON.stringify(url)}, active: false }))).then(() => null)`,
    ),
  );

  return within(`Opening ${String(count)} popup tabs`, () => allOpened);
}

async function openPopupsOn(
  browser: Readonly<Browser>,
  address: string,
  count: number,
): Promise<ReadonlyArray<Page>> {
  await browser.tab.goto(address, { timeout: STEP_MS });
  await within("bringToFront", () => browser.tab.bringToFront());

  return openPopups(browser, count);
}

async function saveFrom(
  browser: Readonly<Browser>,
  target: Readonly<SaveTarget>,
  { path, popups, step, expected }: SaveStep,
): Promise<string> {
  const address = target.address(path);

  const opened = await openPopupsOn(browser, address, popups);

  await Promise.all(
    opened.map((popup, index) =>
      expectText(
        popup.locator(".ext-status").first(),
        `${step}, popup ${String(index + 1)}`,
        expected,
      ),
    ),
  );

  return address;
}

async function withRoomInUtcDay(): Promise<void> {
  const now = Date.now();
  const left = DAY_MS - (now % DAY_MS);

  if (left >= BUDGET_SEQUENCE_MS) return;

  process.stdout.write(
    `Waiting ${String(Math.ceil(left / 1000))} s for the next UTC day, so the Daily budget holds for both Saves\n`,
  );
  await delay(left);
}

async function saveAndSpendBudget(
  browser: Readonly<Browser>,
  target: Readonly<SaveTarget>,
): Promise<void> {
  const [, saved] = await Promise.all([
    target.twoSavesAtOnce(),
    saveFrom(browser, target, {
      path: "/first",
      popups: 2,
      step: "Two Saves at once",
      expected: TEXT.saved,
    }),
  ]);

  process.stdout.write("Both Save requests reached the forwarder before either was forwarded\n");
  await target.expectOneItem(saved);
  await saveFrom(browser, target, {
    path: "/second",
    popups: 1,
    step: "A Save past the Daily budget",
    expected: TEXT.budgetSpent,
  });
  await target.expectOneItem(saved);
}

async function nameCutOffSave(
  browser: Readonly<Browser>,
  target: Readonly<SaveTarget>,
): Promise<void> {
  const address = target.address("/cut-off");
  const workerUrl = browser.worker.url();
  const popupUrl = new URL("popup.html", workerUrl).href;
  const arrived = target.holdNextSave();

  const [popup] = await openPopupsOn(browser, address, 1);

  await within("The Save request that is cut off", () => arrived);
  await popup?.close();
  await within("Stopping the worker", () => stopWorker(browser.context, workerUrl));
  await browser.tab.goto(popupUrl, { timeout: STEP_MS });
  await expectText(
    browser.tab.locator(".ext-cut-off"),
    "The popup after a Save that was cut off",
    `${TEXT.cutOff}${shownUrl(address)}`,
  );
  await browser.tab.goto(popupUrl, { timeout: STEP_MS });
  await expectText(browser.tab.locator(".ext-status"), "The popup after that", TEXT.nonWebTab);

  if ((await browser.tab.locator(".ext-cut-off").textContent()) !== "") {
    throw new SaveCheckFailed("The popup named the cut-off Save twice");
  }
}

async function saveThroughPopups(
  folder: string,
  work: string,
  held: Readonly<Resources>,
): Promise<void> {
  const target = await startSaveTarget(work, held);
  const extension = grantedCopy(folder, work, target);
  const chromium = held.own(
    await launchWithExtension(extension, join(work, "save-profile"), [ARTICLE_HOST]),
    "Chromium",
    (owned) => owned.close(),
  );
  const { context } = chromium;
  const browser: Browser = {
    context,
    worker: await startedWorker(context),
    tab: context.pages()[0] ?? (await within("Opening a tab", () => context.newPage())),
  };

  await configure(browser, target);
  await followOtherPages(browser.tab, browser.worker, target);
  await withRoomInUtcDay();
  await within(
    "The Saves on one Daily budget",
    () => saveAndSpendBudget(browser, target),
    BUDGET_SEQUENCE_MS,
  );
  await nameCutOffSave(browser, target);
  await chromium.close();
}

export async function saveInChromium(
  folder: string,
  work: string,
  held: Readonly<Resources>,
): Promise<void> {
  await withCleanup(
    { event: "save-check-not-released", fields: {} },
    () => saveThroughPopups(folder, work, held),
    () => held.releaseAll(),
  );
}
