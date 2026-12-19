import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { SETTINGS } from "../web/src/access-text.ts";
import { REDDIT_ACCOUNT_TEXT } from "../web/src/reddit-account-text.ts";
import { REDDIT_TEXT } from "../web/src/reddit-text.ts";
import { expectFitsPhone, openInstanceSettings, shownText } from "./screen-checks.ts";

const SESSION = "a-smoke-session-value.that_is-not-real";

const section = (page: Page) =>
  page.getByRole("region", { name: REDDIT_ACCOUNT_TEXT.sectionTitle, exact: true });

const button = (page: Page, name: string) =>
  section(page).getByRole("button", { name, exact: true });

const sessionField = (page: Page) =>
  page.getByLabel(REDDIT_ACCOUNT_TEXT.fieldLabel, { exact: true });

async function pickArchiveFill(page: Page, option: string, note: string): Promise<void> {
  const radio = page
    .getByRole("radiogroup", { name: REDDIT_TEXT.fieldLabel, exact: true })
    .getByRole("radio", { name: option, exact: true });

  await radio.click();
  await expect(radio).toBeChecked();
  await expect(page.getByText(note, { exact: true })).toBeVisible();
}

const accountRead = (url: URL) => url.pathname === "/api/settings/reddit-account";

async function pickBeforeAccountRead(
  page: Page,
  pick: Readonly<{ option: string; note: string; state: string }>,
): Promise<void> {
  const answered = Promise.withResolvers<void>();

  await page.route(accountRead, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();

      return;
    }

    const read = await route.fetch();

    await answered.promise;
    await route.fulfill({ response: read });
  });
  try {
    await page.reload();
    await pickArchiveFill(page, pick.option, pick.note);
    answered.resolve();
    await expect(section(page).getByText(pick.state)).toBeVisible();
  } finally {
    answered.resolve();
    await page.unroute(accountRead);
  }
}

export async function redditAccountFlow(page: Page): Promise<void> {
  await openInstanceSettings(page);
  await expect(
    page.getByRole("heading", { name: REDDIT_ACCOUNT_TEXT.sectionTitle, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(REDDIT_ACCOUNT_TEXT.stateNoneFilled, { exact: true })).toBeVisible();
  await pickBeforeAccountRead(page, {
    option: REDDIT_TEXT.optionOff,
    note: REDDIT_TEXT.stateOff,
    state: REDDIT_ACCOUNT_TEXT.stateNoneLinkOnly,
  });
  await pickArchiveFill(page, REDDIT_TEXT.optionOn, REDDIT_TEXT.stateOn);
  await expect(section(page).getByText(REDDIT_ACCOUNT_TEXT.stateNoneFilled)).toBeVisible();
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).toHaveAttribute("aria-disabled", "true");
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).toHaveAccessibleDescription(
    REDDIT_ACCOUNT_TEXT.stateNoneFilled,
  );
  await expect(button(page, REDDIT_ACCOUNT_TEXT.disconnect)).toHaveAccessibleDescription(
    REDDIT_ACCOUNT_TEXT.stateNoneFilled,
  );
  await expect(
    section(page).getByText(REDDIT_ACCOUNT_TEXT.removeNothing, { exact: true }),
  ).toHaveCount(0);

  await button(page, REDDIT_ACCOUNT_TEXT.connect).click();
  await expect(shownText(page, REDDIT_ACCOUNT_TEXT.valueNeeded, { exact: true })).toBeVisible();

  await sessionField(page).fill(SESSION);
  await button(page, REDDIT_ACCOUNT_TEXT.connect).click();
  await expect(shownText(page, REDDIT_ACCOUNT_TEXT.connected, { exact: true })).toBeVisible();
  await expect(page.getByText(REDDIT_ACCOUNT_TEXT.stateConnected, { exact: true })).toBeVisible();
  await expect(button(page, REDDIT_ACCOUNT_TEXT.verify)).not.toHaveAttribute("aria-describedby");
  await expect(sessionField(page)).toHaveAttribute(
    "placeholder",
    REDDIT_ACCOUNT_TEXT.fieldPlaceholder,
  );
  await expect(sessionField(page)).toHaveValue("");

  await page.reload();
  await expect(page.getByText(REDDIT_ACCOUNT_TEXT.stateConnected, { exact: true })).toBeVisible();
  await expect(page.getByText(SESSION)).toHaveCount(0);

  await expectFitsPhone(page);

  await button(page, REDDIT_ACCOUNT_TEXT.disconnect).click();
  await expect(shownText(page, REDDIT_ACCOUNT_TEXT.disconnected, { exact: true })).toBeVisible();
  await expect(page.getByText(REDDIT_ACCOUNT_TEXT.stateNoneFilled, { exact: true })).toBeVisible();

  await button(page, REDDIT_ACCOUNT_TEXT.connectExtension).click();
  await expect(
    shownText(page, REDDIT_ACCOUNT_TEXT.extensionMissing, { exact: true }),
  ).toBeVisible();

  await expectFitsPhone(page);

  const scopes = page.getByRole("group", { name: SETTINGS.scopesLabel, exact: true });

  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeReddit })).not.toBeChecked();
  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeRead })).toBeChecked();
}
