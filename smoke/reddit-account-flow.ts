import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { SETTINGS } from "../web/src/access-text.ts";
import { REDDIT_ACCOUNT_TEXT } from "../web/src/reddit-account-text.ts";
import { REDDIT_TEXT } from "../web/src/reddit-text.ts";
import { FIELD_TEXT } from "../web/src/text.ts";
import { runOnDatabase } from "./saved-item.ts";
import {
  expectFitsPhone,
  shownText,
  expectException,
  goToSetting,
  openSetting,
  setting,
} from "./screen-checks.ts";

const SESSION = "a-smoke-session-value.that_is-not-real";

const section = (page: Page) => setting(page, "reddit");

const button = (page: Page, name: string) =>
  section(page).getByRole("button", { name, exact: true });

const sessionField = (page: Page) =>
  page.getByLabel(REDDIT_ACCOUNT_TEXT.fieldLabel, { exact: true });

async function pickArchiveFill(page: Page, option: string): Promise<void> {
  const radio = page
    .getByRole("radiogroup", { name: REDDIT_TEXT.fieldLabel, exact: true })
    .getByRole("radio", { name: option, exact: true });

  await radio.click();
  await expect(radio).toBeChecked();
}

async function reconnectedAfterItExpired(page: Page): Promise<void> {
  await runOnDatabase("update reddit_account set state = 'expired'");
  await page.reload();
  await expectException(page, "reddit", "sessionExpired");
  await pickArchiveFill(page, REDDIT_TEXT.optionOff);
  await expect(section(page).getByText(REDDIT_ACCOUNT_TEXT.stateExpiredLinkOnly)).toBeVisible();
  await pickArchiveFill(page, REDDIT_TEXT.optionOn);
  await expect(section(page).getByText(REDDIT_ACCOUNT_TEXT.stateExpiredFilled)).toBeVisible();
  await sessionField(page).fill(SESSION);
  await button(page, REDDIT_ACCOUNT_TEXT.connect).click();
  await expectException(page, "reddit", null);
}

export async function redditAccountFlow(page: Page): Promise<void> {
  await openSetting(page, "reddit");
  await expectException(page, "reddit", null);
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).toHaveAttribute("aria-disabled", "true");
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).toHaveAccessibleDescription(
    REDDIT_ACCOUNT_TEXT.resultNotConfigured,
  );
  await expect(button(page, REDDIT_ACCOUNT_TEXT.disconnect)).toHaveAccessibleDescription(
    REDDIT_ACCOUNT_TEXT.removeNothing,
  );

  await button(page, REDDIT_ACCOUNT_TEXT.connect).click();
  await expect(shownText(page, REDDIT_ACCOUNT_TEXT.valueNeeded, { exact: true })).toBeVisible();

  await sessionField(page).fill(SESSION);
  await button(page, REDDIT_ACCOUNT_TEXT.connect).click();
  await expect(shownText(page, REDDIT_ACCOUNT_TEXT.connected, { exact: true })).toBeVisible();
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(sessionField(page)).toHaveAttribute("placeholder", FIELD_TEXT.saved);
  await expect(sessionField(page)).toHaveValue("");

  await page.reload();
  await expect(sessionField(page)).toHaveAttribute("placeholder", FIELD_TEXT.saved);
  await expect(page.getByText(SESSION)).toHaveCount(0);

  await expectFitsPhone(page);
  await reconnectedAfterItExpired(page);

  await button(page, REDDIT_ACCOUNT_TEXT.disconnect).click();
  await expect(shownText(page, REDDIT_ACCOUNT_TEXT.disconnected, { exact: true })).toBeVisible();
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).toHaveAccessibleDescription(
    REDDIT_ACCOUNT_TEXT.resultNotConfigured,
  );

  await button(page, REDDIT_ACCOUNT_TEXT.connectExtension).click();
  await expect(
    shownText(page, REDDIT_ACCOUNT_TEXT.extensionMissing, { exact: true }),
  ).toBeVisible();

  await expectFitsPhone(page);
  await goToSetting(page, "tokens");

  const scopes = page.getByRole("group", { name: SETTINGS.scopesLabel, exact: true });

  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeReddit })).not.toBeChecked();
  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeRead })).toBeChecked();
}
