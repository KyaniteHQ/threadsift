import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { sequence } from "../tools/readme-images/sequence.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { SETTING_IDS, SETTINGS_PATH, settingPath } from "../web/src/address.ts";
import type { SettingId } from "../web/src/address.ts";
import { AI_TEXT } from "../web/src/ai-text.ts";
import { SETTINGS_PAGE } from "../web/src/settings-text.ts";
import { heldGet } from "./held-reads.ts";
import {
  PHONE,
  atViewport,
  expectNoSidewaysScroll,
  expectTarget,
  expectDisplayed,
  expectSetting,
  goToSetting,
  menuEntry,
  openOwnerMenu,
  settingEntry,
  settingHeading,
  settingList,
} from "./screen-checks.ts";

const OLD_HASHES: ReadonlyArray<readonly [hash: string, id: SettingId]> = [
  ...SETTING_IDS.map((id) => [id, id] as const),
  ["reddit-account", "reddit"],
];

const SHORT_WINDOW = { width: 844, height: 390 };

const TAB_PRESSES = 30;

const aiReads = (url: URL) => url.pathname === "/api/settings/ai";

const LIST_ONLY = new RegExp(`${SETTINGS_PATH}$`, "u");

const copyButton = (box: Locator) => box.getByRole("button", { name: /^(Copy|Copied)$/u });

export async function expectCommandsFit(page: Page): Promise<void> {
  await expect(page.locator(".cmd-box").first()).toBeVisible();

  const boxes = await page.locator(".cmd-box").all();

  await Promise.all(
    boxes.map(async (box) => {
      await expect(copyButton(box)).toBeVisible();

      const { scrollWidth, clientWidth } = await box
        .locator("pre")
        .evaluate((pre) => ({ scrollWidth: pre.scrollWidth, clientWidth: pre.clientWidth }));

      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    }),
  );
}

export async function expectCopy(page: Page, box: Locator, text: string): Promise<void> {
  const { origin } = new URL(page.url());
  const output = box.locator("output");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await copyButton(box).click();
  await expect(output).toHaveText(SETTINGS.copied);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);

  await page.context().clearPermissions();
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await copyButton(box).click();
  await expect(box.getByText(SETTINGS.commandCopyFailed, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(text);
}

async function everyAddress(page: Page): Promise<void> {
  await sequence(OLD_HASHES, async ([hash, id]) => {
    await page.goto(`${SETTINGS_PATH}#${hash}`);
    await expectSetting(page, id);
    await expect(settingEntry(page, id)).toHaveAttribute("aria-current", "page");
  });
  await page.goto(`${settingPath("obsidian")}#tokens`);
  await expectSetting(page, "tokens");
  await page.goto(`${SETTINGS_PATH}?openrouter=incomplete#ai`);
  await expect(page.getByText(AI_TEXT.connectIncomplete, { exact: true }).first()).toBeVisible();
  await expectDisplayed(page, "ai");
  await sequence(SETTING_IDS, (id) => goToSetting(page, id));
  await page.reload();
  await expectSetting(page, "tokens");
}

async function expectTabStaysIn(page: Page, id: SettingId): Promise<void> {
  const reached = new Set<string>();

  await sequence(Array.from({ length: TAB_PRESSES }), async () => {
    await page.keyboard.press("Tab");

    const owner = await page.evaluate(
      () => document.activeElement?.closest("main section[id]")?.id ?? null,
    );

    if (owner !== null) reached.add(owner);
  });
  expect([...reached]).toEqual([id]);
}

async function noticeWaitsForItsForm(page: Page): Promise<void> {
  const answer = heldGet();

  await page.route(aiReads, answer.hold);
  await page.goto(`${settingPath("ai")}?openrouter=possible-orphan`);
  await answer.reached;
  await goToSetting(page, "github");
  answer.release();
  await expect(
    page.getByRole("combobox", { name: AI_TEXT.provider, exact: true, includeHidden: true }),
  ).toBeAttached();
  await page.goBack();
  await expectSetting(page, "ai");
  await expect(
    page.getByText(AI_TEXT.connectPossibleOrphan, { exact: true }).first(),
  ).toBeVisible();
  await page.unroute(aiReads);
}

async function markedInTheMenu(page: Page): Promise<void> {
  await openOwnerMenu(page);
  await expect(menuEntry(page, SETTINGS_PAGE.title)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
}

async function backAndForward(page: Page): Promise<void> {
  await page.goto(SETTINGS_PATH);
  await expectDisplayed(page, "look");
  await expect(page).toHaveURL(LIST_ONLY);
  await expect(settingEntry(page, "look")).toHaveAttribute("aria-current", "page");
  await goToSetting(page, "github");
  await goToSetting(page, "grok-bot");
  await page.goBack();
  await expectSetting(page, "github");
  await expectTabStaysIn(page, "github");
  await page.goForward();
  await expectSetting(page, "grok-bot");
  await expectTabStaysIn(page, "grok-bot");
}

async function listOnAPhone(page: Page): Promise<void> {
  const back = page
    .locator(".pg-head")
    .getByRole("link", { name: SETTINGS_PAGE.title, exact: true });

  await atViewport(page, PHONE, async () => {
    await expect(settingList(page)).toBeHidden();
    await expectDisplayed(page, "grok-bot");
    await expectTarget(back);
    await settingHeading(page, "grok-bot").focus();
    await expectTabStaysIn(page, "grok-bot");
    await expectNoSidewaysScroll(page);
    await back.click();
    await expect(page).toHaveURL(LIST_ONLY);
    await expectDisplayed(page, null);
    await expect(settingEntry(page, "grok-bot")).toBeFocused();
    await Promise.all(
      (await settingList(page).getByRole("link").all()).map((entry) => expectTarget(entry)),
    );
    await expectNoSidewaysScroll(page);
    await page.goBack();
    await expectSetting(page, "grok-bot");
    await page.goForward();
    await expect(settingEntry(page, "grok-bot")).toBeFocused();
  });
  await expectDisplayed(page, "look");
  await atViewport(page, PHONE, async () => {
    await expect(settingList(page)).toBeVisible();
    await expectDisplayed(page, null);
  });
}

async function onAShortWindow(page: Page): Promise<void> {
  await atViewport(page, SHORT_WINDOW, async () => {
    await page.goto(SETTINGS_PATH);
    await settingEntry(page, "tokens").scrollIntoViewIfNeeded();
    await expect(settingEntry(page, "tokens")).toBeInViewport({ ratio: 1 });
    await goToSetting(page, "tokens");
    await expect(settingHeading(page, "tokens")).toBeInViewport({ ratio: 1 });
  });
}

async function theShownSettingIsReadFirst(page: Page): Promise<void> {
  const reads: Array<string> = [];

  page.on("request", (request) => {
    const { pathname } = new URL(request.url());

    if (pathname.startsWith("/api/settings/") && pathname !== "/api/settings/look") {
      reads.push(pathname);
    }
  });
  await page.goto(settingPath("obsidian"));
  await expectSetting(page, "obsidian");
  await expect.poll(() => reads[0]).toBe("/api/settings/obsidian");
}

async function closedToADemoVisitor(page: Page): Promise<void> {
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();

    await route.fulfill({
      response,
      json: { ...z.record(z.string(), z.json()).parse(await response.json()), state: "demo" },
    });
  });
  await page.goto(settingPath("tokens"));
  await expect(page).toHaveURL(/\/$/u);
  await expect(settingList(page)).toHaveCount(0);
}

export async function railFlow(page: Page): Promise<void> {
  await everyAddress(page);
  await markedInTheMenu(page);
  await noticeWaitsForItsForm(page);
  await backAndForward(page);
  await listOnAPhone(page);
  await onAShortWindow(page);

  const other = await page.context().newPage();

  await theShownSettingIsReadFirst(other);
  await closedToADemoVisitor(other);
  await other.close();
}
