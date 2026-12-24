import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { OWNER_KEY_PATTERN } from "../src/core/contract/access-contract.ts";
import { OWNER_KEY, SETTINGS } from "../web/src/access-text.ts";
import { GITHUB_TEXT } from "../web/src/github-text.ts";
import { SETTINGS_PAGE } from "../web/src/settings-text.ts";
import { CLOSE_LABEL } from "../web/src/text.ts";
import { submitOwnerKey } from "./access-flow.ts";
import { heldAnswer } from "./held-reads.ts";
import { ownerKey } from "./owner-session.ts";
import {
  expectDisplayed,
  expectSetting,
  goToSetting,
  messages,
  setting,
  settingEntry,
} from "./screen-checks.ts";

const MESSAGES = [
  SETTINGS_PAGE.keyReady,
  SETTINGS_PAGE.keyUnconfirmed,
  SETTINGS_PAGE.tokenReady,
] as const;

const message = (page: Page, text: string) => messages(page).filter({ hasText: text });

async function expectMessages(page: Page, texts: ReadonlyArray<string>): Promise<void> {
  await Promise.all(
    MESSAGES.map((text) => expect(message(page, text)).toHaveCount(texts.includes(text) ? 1 : 0)),
  );
}

async function createdWhileHidden(page: Page): Promise<string> {
  const tokens = setting(page, "tokens");
  const value = tokens.getByLabel(SETTINGS.tokenValue, { exact: true });
  const answer = heldAnswer("POST");

  await page.route("**/api/tokens", answer.hold);
  await page.goto("/settings/tokens");
  await tokens.getByLabel(SETTINGS.tokenName, { exact: true }).fill("Arrives while hidden");
  await tokens.getByRole("button", { name: SETTINGS.createToken, exact: true }).click();
  await answer.reached;
  await goToSetting(page, "github");
  await expectMessages(page, []);
  await answer.release();
  await expectMessages(page, [SETTINGS_PAGE.tokenReady]);
  await expect(settingEntry(page, "tokens")).toHaveText("Agent tokens");
  await message(page, SETTINGS_PAGE.tokenReady)
    .getByRole("button", { name: SETTINGS_PAGE.show, exact: true })
    .click();
  await expectSetting(page, "tokens");
  await expect(value).toBeVisible();
  await expectMessages(page, []);
  await page.unroute("**/api/tokens");

  return value.inputValue();
}

async function closedMessageStaysClosed(page: Page, token: string): Promise<void> {
  await goToSetting(page, "github");
  await expectMessages(page, [SETTINGS_PAGE.tokenReady]);
  await expect(message(page, SETTINGS_PAGE.tokenReady)).not.toContainText(token);
  await message(page, SETTINGS_PAGE.tokenReady).hover();
  await message(page, SETTINGS_PAGE.tokenReady)
    .getByRole("button", { name: CLOSE_LABEL, exact: true })
    .click();
  await expectMessages(page, []);
  await goToSetting(page, "look");
  await expectMessages(page, []);
  await goToSetting(page, "tokens");
  await goToSetting(page, "look");
  await expectMessages(page, [SETTINGS_PAGE.tokenReady]);
}

async function keyAndTokenTogether(page: Page, key: string): Promise<void> {
  const section = setting(page, "owner-key");
  const shownKey = section.getByLabel(OWNER_KEY.title, { exact: true });

  await goToSetting(page, "owner-key");
  await section.getByLabel(OWNER_KEY.current, { exact: true }).fill(key);
  await section.getByRole("button", { name: OWNER_KEY.change, exact: true }).click();
  await expect(shownKey).toHaveValue(OWNER_KEY_PATTERN);
  await expectMessages(page, [SETTINGS_PAGE.tokenReady]);

  const value = await shownKey.inputValue();

  await goToSetting(page, "look");
  await expectMessages(page, [SETTINGS_PAGE.keyReady, SETTINGS_PAGE.tokenReady]);
  await page.route("**/api/owner-key/activate", (route) => route.abort());
  await goToSetting(page, "owner-key");
  await expect(shownKey).toHaveValue(value);
  await section.getByLabel(OWNER_KEY.keySaved, { exact: true }).check();
  await section.getByRole("button", { name: OWNER_KEY.activate, exact: true }).click();
  await expect(section.getByText(OWNER_KEY.activationFailed, { exact: true })).toBeVisible();
  await goToSetting(page, "look");
  await expectMessages(page, [SETTINGS_PAGE.keyUnconfirmed, SETTINGS_PAGE.tokenReady]);
}

async function endedSessionRemovesThem(page: Page, key: string): Promise<void> {
  const github = setting(page, "github");

  await goToSetting(page, "github");
  await expectMessages(page, [SETTINGS_PAGE.keyUnconfirmed, SETTINGS_PAGE.tokenReady]);
  await page.context().clearCookies();
  await github.getByLabel(GITHUB_TEXT.fieldLabel, { exact: true }).fill("a-made-up-smoke-token");
  await github.getByRole("button", { name: GITHUB_TEXT.save, exact: true }).click();
  await expect(page).toHaveTitle("Sign in to Threadsift");
  await expectMessages(page, []);
  await submitOwnerKey(page, key);
  await expectDisplayed(page, "github");
  await expectMessages(page, []);
}

export async function oneTimeValues(page: Page): Promise<void> {
  const key = await ownerKey();
  const other = await page.context().newPage();
  const token = await createdWhileHidden(other);

  await closedMessageStaysClosed(other, token);
  await keyAndTokenTogether(other, key);
  await endedSessionRemovesThem(other, key);
  await other.close();
}
