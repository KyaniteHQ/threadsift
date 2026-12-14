import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  SETUP_ROUTINES,
  THREADSIFT_BOT_TEMPLATE_URL,
} from "../src/core/contract/grok-bot-contract.ts";
import { OWNER_KEY } from "../web/src/access-text.ts";
import { BOT_SETUP_TEXT } from "../web/src/bot-setup-text.ts";
import { GROK_BOT_TEXT } from "../web/src/grok-bot-text.ts";
import { BOT_SETUP_NAME } from "../web/src/text.ts";
import {
  atPhoneWidth,
  expectFitsPhone,
  expectNoSidewaysScroll,
  openInstanceSettings,
  openOwnerMenu,
  shownText,
} from "./screen-checks.ts";
import { expectCommandsFit, expectCopy, expectCurrentSection } from "./settings-rail-flow.ts";

const ADDRESS = "https://api2.cursor.sh/automations/webhook/00000000-0000-4000-8000-000000000000";

const OTHER_ADDRESS = "https://example.com/automations/webhook/other";

const KEY = "a-smoke-routine-key-of-one-line";

const section = (page: Page) =>
  page.getByRole("region", { name: GROK_BOT_TEXT.sectionTitle, exact: true });

const button = (page: Page, name: string) =>
  section(page).getByRole("button", { name, exact: true });

const addressField = (page: Page) =>
  page.getByRole("textbox", { name: GROK_BOT_TEXT.addressLabel, exact: true });

const keyField = (page: Page) => page.getByLabel(GROK_BOT_TEXT.keyLabel, { exact: true });

async function openSection(page: Page): Promise<void> {
  await openInstanceSettings(page);
  await expect(
    page.getByRole("heading", { name: GROK_BOT_TEXT.sectionTitle, exact: true }),
  ).toBeVisible();
}

export async function grokBotFlow(page: Page): Promise<void> {
  await openSection(page);
  await expect(page.getByText(GROK_BOT_TEXT.stateNone, { exact: true })).toBeVisible();
  await expect(button(page, GROK_BOT_TEXT.test)).toHaveAttribute("aria-disabled", "true");
  await expect(button(page, GROK_BOT_TEXT.test)).toHaveAccessibleDescription(
    GROK_BOT_TEXT.stateNone,
  );
  await expect(button(page, GROK_BOT_TEXT.remove)).toHaveAccessibleDescription(
    GROK_BOT_TEXT.stateNone,
  );
  await expect(section(page).getByText(GROK_BOT_TEXT.removeNothing, { exact: true })).toHaveCount(
    0,
  );

  await addressField(page).fill(ADDRESS);
  await button(page, GROK_BOT_TEXT.save).click();
  await expect(shownText(page, GROK_BOT_TEXT.keyNeeded, { exact: true })).toBeVisible();

  await keyField(page).fill(KEY);

  const xRead = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/settings/x" &&
      response.request().method() === "GET",
  );

  await button(page, GROK_BOT_TEXT.save).click();
  await expect(shownText(page, GROK_BOT_TEXT.saved, { exact: true })).toBeVisible();
  await xRead;
  await page.locator(".pg").evaluate((scroller) => {
    scroller.scrollTo(0, 0);
  });
  await expectCurrentSection(page, OWNER_KEY.title);
  await expect(page.getByText(GROK_BOT_TEXT.stateSaved, { exact: true })).toBeVisible();
  await expect(button(page, GROK_BOT_TEXT.test)).not.toHaveAttribute("aria-describedby");
  await expect(keyField(page)).toHaveAttribute("placeholder", GROK_BOT_TEXT.keySavedPlaceholder);
  await expect(keyField(page)).toHaveValue("");

  await page.reload();
  await expect(addressField(page)).toHaveValue(ADDRESS);
  await expect(page.getByText(KEY)).toHaveCount(0);

  await addressField(page).fill(OTHER_ADDRESS);
  await expect(page.getByText(GROK_BOT_TEXT.keyNewAddress, { exact: true })).toBeVisible();

  await expectFitsPhone(page);

  await button(page, GROK_BOT_TEXT.remove).click();
  await expect(shownText(page, GROK_BOT_TEXT.removed, { exact: true })).toBeVisible();
  await expect(page.getByText(GROK_BOT_TEXT.stateNone, { exact: true })).toBeVisible();
  await expect(addressField(page)).toHaveValue("");

  await botSetupFlow(page);
}

async function botSetupFlow(page: Page): Promise<void> {
  await section(page).getByRole("link", { name: GROK_BOT_TEXT.settingsLink }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: BOT_SETUP_NAME, exact: true }),
  ).toBeVisible();
  await openOwnerMenu(page);
  await page.getByRole("dialog").getByRole("link", { name: BOT_SETUP_NAME, exact: true }).click();
  await expect(
    page.getByRole("link", { name: BOT_SETUP_TEXT.templateOpen, exact: true }),
  ).toHaveAttribute("href", THREADSIFT_BOT_TEMPLATE_URL);
  await expect(page.locator(".bs-routines code")).toHaveText([...SETUP_ROUTINES]);
  await expectCopy(page, page.locator(".cmd-box").first(), THREADSIFT_BOT_TEMPLATE_URL);
  await expect(page.getByLabel(GROK_BOT_TEXT.addressLabel, { exact: true })).toHaveValue("");
  const send = page.getByRole("button", { name: BOT_SETUP_TEXT.sendTask, exact: true });
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await expect(send).toHaveAccessibleDescription(GROK_BOT_TEXT.resultNotConfigured);
  await expectCommandsFit(page);
  await atPhoneWidth(page, async () => {
    await expectNoSidewaysScroll(page);
    await expectCommandsFit(page);
  });
}
