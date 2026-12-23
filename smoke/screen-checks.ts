import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { z } from "zod";

import { COMMENTS_TITLE } from "../src/core/contract/reader-text.ts";
import { SETTING_IDS, settingPath } from "../web/src/address.ts";
import type { SettingId } from "../web/src/address.ts";
import { ANNOUNCE_SETTLE_MS } from "../web/src/Announcement.tsx";
import { PAGE } from "../web/src/pages.ts";
import { DELETE_LABEL, MORE_LABEL } from "../web/src/reader-text.ts";
import { EXCEPTION_TEXT } from "../web/src/setting-exceptions.ts";
import { SETTING_TITLES, SETTINGS_PAGE } from "../web/src/settings-text.ts";
import { MENU_LABEL, MESSAGES_LABEL, PAGES_NAV_LABEL } from "../web/src/text.ts";

export const PHONE = { width: 390, height: 844 };

export function shownText(
  scope: Locator | Page,
  text: string | RegExp,
  options?: { exact?: boolean },
): Locator {
  return scope.getByText(text, options).and(scope.locator(":not(.vh, .vh *)"));
}

export async function pastAnnouncements(page: Page): Promise<void> {
  await page.clock.runFor(2 * ANNOUNCE_SETTLE_MS);
}

export const LIVE_REGION = "output, [aria-live]";

export async function watchSpoken(scope: Locator): Promise<void> {
  await scope.evaluate((region, live) => {
    const spoken: Array<string> = [];
    const spokenIn = (node: Node): ReadonlyArray<string> => {
      const element = node instanceof Element ? node : node.parentElement;
      if (element === null) return [];
      const regions = element.closest(live) ? [node] : [...element.querySelectorAll(live)];
      return regions.map((spot) => spot.textContent ?? "").filter((text) => text !== "");
    };
    new MutationObserver((records) => {
      for (const record of records) {
        const changed = record.type === "characterData" ? [record.target] : record.addedNodes;
        for (const node of changed) spoken.push(...spokenIn(node));
        region.dataset["spoken"] = JSON.stringify(spoken);
      }
    }).observe(region, { childList: true, characterData: true, subtree: true });
  }, LIVE_REGION);
}

export async function spokenSoFar(scope: Locator): Promise<ReadonlyArray<string>> {
  return z.array(z.string()).parse(JSON.parse((await scope.getAttribute("data-spoken")) ?? "[]"));
}

const TARGET_PX = 44;

export async function expectTarget(target: Locator): Promise<void> {
  const box = await target.boundingBox();

  expect(box?.width).toBeGreaterThanOrEqual(TARGET_PX);
  expect(box?.height).toBeGreaterThanOrEqual(TARGET_PX);
}

export async function atViewport(
  page: Page,
  size: Readonly<{ width: number; height: number }>,
  steps: () => Promise<void>,
): Promise<void> {
  const entry = page.viewportSize();

  if (entry === null) throw new Error("the smoke runs with a fixed viewport");

  await page.setViewportSize(size);

  try {
    await steps();
  } finally {
    await page.setViewportSize(entry);
  }
}

const app = (page: Page) => page.locator(".app");

const IN_PHONE_BAND = /\bphone\b/u;

export async function atPhoneWidth(page: Page, steps: () => Promise<void>): Promise<void> {
  await atViewport(page, PHONE, async () => {
    await expect(app(page)).toHaveAttribute("data-bp", IN_PHONE_BAND);
    await steps();
  });
  await expect(app(page)).not.toHaveAttribute("data-bp", IN_PHONE_BAND);
}

const MENU_NAME = new RegExp(`^${MENU_LABEL}\\b`, "u");

export const messages = (page: Page) =>
  page.getByRole("region", { name: MESSAGES_LABEL, exact: true }).locator(":scope > div");

const masthead = (page: Page) => page.getByRole("banner");

export const menuButton = (page: Page) => masthead(page).getByRole("button", { name: MENU_NAME });

export async function asDemoVisitor(page: Page): Promise<() => Promise<void>> {
  const session = "**/api/session";

  await page.route(session, async (route) => {
    const response = await route.fetch();
    const read: unknown = await response.json();

    await route.fulfill({ response, json: Object.assign({}, read, { state: "demo" }) });
  });

  return () => page.unroute(session);
}

export async function openOwnerMenu(page: Page): Promise<void> {
  await menuButton(page).click();
}

export const menuEntry = (page: Page, name: string) =>
  page.getByRole("menu").getByRole("menuitem", { name, exact: true });

export const mainPages = (page: Page) =>
  page.getByRole("navigation", { name: PAGES_NAV_LABEL, exact: true });

export async function openReaderMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: MORE_LABEL, exact: true }).click();
}

export async function jumpToComments(page: Page): Promise<void> {
  await openReaderMenu(page);
  await menuEntry(page, COMMENTS_TITLE).click();
}

export async function askToDelete(page: Page): Promise<void> {
  await openReaderMenu(page);
  await menuEntry(page, DELETE_LABEL).click();
}

export async function openFromMasthead(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await mainPages(page).getByRole("link", { name, exact: true }).click();
}

export async function openFromMenu(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await openOwnerMenu(page);
  await menuEntry(page, name).click();
}

export async function openInstanceSettings(page: Page): Promise<void> {
  await openFromMenu(page, PAGE.settings.label);
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      column: (document.querySelector("main")?.scrollWidth ?? 0) - window.innerWidth,
    };
  });

  expect(overflow.page).toBeLessThanOrEqual(0);
  expect(overflow.column).toBeLessThanOrEqual(0);
}

export const expectFitsPhone = (page: Page): Promise<void> =>
  atPhoneWidth(page, () => expectNoSidewaysScroll(page));

export async function expectScrollEnded(scroller: Locator): Promise<void> {
  await expect
    .poll(() =>
      scroller.evaluate(async (element) => {
        const before = element.scrollTop;

        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        });

        return element.scrollTop - before;
      }),
    )
    .toBe(0);
}

export const settingList = (page: Page) =>
  page.getByRole("navigation", { name: SETTINGS_PAGE.title, exact: true });

export const settingEntry = (page: Page, id: SettingId) =>
  settingList(page).locator(`a[href="${settingPath(id)}"]`);

export const setting = (page: Page, id: SettingId) =>
  page.getByRole("region", { name: SETTING_TITLES[id], exact: true });

export const settingHeading = (page: Page, id: SettingId) =>
  page.getByRole("heading", { level: 2, name: SETTING_TITLES[id], exact: true });

const displayedSettings = (page: Page): Promise<ReadonlyArray<string>> =>
  page.evaluate(
    (ids) =>
      ids.filter((id) => {
        const section = document.querySelector(`#${id}`);

        return section?.checkVisibility() === true;
      }),
    SETTING_IDS,
  );

export async function expectDisplayed(page: Page, id: SettingId | null): Promise<void> {
  await expect.poll(() => displayedSettings(page)).toEqual(id === null ? [] : [id]);
}

export async function expectSetting(page: Page, id: SettingId): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`${settingPath(id)}$`, "u"));
  await expect(settingHeading(page, id)).toBeFocused();
  await expectDisplayed(page, id);
}

export async function goToSetting(page: Page, id: SettingId): Promise<void> {
  await settingEntry(page, id).click();
  await expectSetting(page, id);
}

export async function openSetting(page: Page, id: SettingId): Promise<void> {
  await page.goto(settingPath(id));
  await expectSetting(page, id);
}

export async function expectException(
  page: Page,
  id: SettingId,
  exception: keyof typeof EXCEPTION_TEXT | null,
): Promise<void> {
  const words = exception === null ? "" : EXCEPTION_TEXT[exception];

  await expect(settingEntry(page, id)).toHaveText(`${SETTING_TITLES[id]}${words}`);
}
