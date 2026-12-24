import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { THREADSIFT_BOT_TEMPLATE_URL } from "../src/core/contract/grok-bot-contract.ts";
import { BOT_SETUP_TEXT } from "../web/src/bot-setup-text.ts";
import { GROK_BOT_TEXT } from "../web/src/grok-bot-text.ts";
import { BOT_SETUP_NAME, FIELD_TEXT, helpName } from "../web/src/text.ts";
import {
  atPhoneWidth,
  expectFitsPhone,
  expectNoSidewaysScroll,
  menuEntry,
  openOwnerMenu,
  shownText,
  openSetting,
  setting,
} from "./screen-checks.ts";
import { expectCommandsFit, expectCopy } from "./settings-rail-flow.ts";

const ADDRESS = "https://api2.cursor.sh/automations/webhook/00000000-0000-4000-8000-000000000000";

const OTHER_ADDRESS = "https://example.com/automations/webhook/other";

const KEY = "a-smoke-routine-key-of-one-line";

const section = (page: Page) => setting(page, "grok-bot");

const button = (page: Page, name: string) =>
  section(page).getByRole("button", { name, exact: true });

const addressField = (page: Page) =>
  page.getByRole("textbox", { name: GROK_BOT_TEXT.addressLabel, exact: true });

const keyField = (page: Page) => page.getByLabel(GROK_BOT_TEXT.keyLabel, { exact: true });

export async function grokBotFlow(page: Page): Promise<void> {
  await openSetting(page, "grok-bot");
  await expect(button(page, GROK_BOT_TEXT.test)).toHaveAttribute("aria-disabled", "true");
  await expect(button(page, GROK_BOT_TEXT.test)).toHaveAccessibleDescription(
    `${GROK_BOT_TEXT.resultNotConfigured} ${GROK_BOT_TEXT.testCost}`,
  );
  await expect(button(page, GROK_BOT_TEXT.remove)).toHaveAccessibleDescription(
    GROK_BOT_TEXT.removeNothing,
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
  await expect(button(page, GROK_BOT_TEXT.test)).toHaveAccessibleDescription(
    GROK_BOT_TEXT.testCost,
  );
  await expect(keyField(page)).toHaveAttribute("placeholder", FIELD_TEXT.saved);
  await expect(keyField(page)).toHaveValue("");

  await page.reload();
  await expect(addressField(page)).toHaveValue(ADDRESS);
  await expect(page.getByText(KEY)).toHaveCount(0);

  await addressField(page).fill(OTHER_ADDRESS);
  await expect(page.getByText(GROK_BOT_TEXT.keyNewAddress, { exact: true })).toBeVisible();

  await expectFitsPhone(page);

  await button(page, GROK_BOT_TEXT.remove).click();
  await expect(shownText(page, GROK_BOT_TEXT.removed, { exact: true })).toBeVisible();
  await expect(button(page, GROK_BOT_TEXT.remove)).toHaveAccessibleDescription(
    GROK_BOT_TEXT.removeNothing,
  );
  await expect(addressField(page)).toHaveValue(OTHER_ADDRESS);

  await botSetupFlow(page);
}

async function botSetupFlow(page: Page): Promise<void> {
  await section(page).getByRole("link", { name: GROK_BOT_TEXT.settingsLink }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: BOT_SETUP_NAME, exact: true }),
  ).toBeVisible();
  await openOwnerMenu(page);
  await menuEntry(page, BOT_SETUP_NAME).click();
  await expect(
    page.getByRole("link", { name: BOT_SETUP_TEXT.templateOpen, exact: true }),
  ).toHaveAttribute("href", THREADSIFT_BOT_TEMPLATE_URL);
  await expect(
    page.getByRole("button", { name: helpName(BOT_SETUP_TEXT.step1Title), exact: true }),
  ).toHaveAccessibleDescription(BOT_SETUP_TEXT.step1Help);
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
