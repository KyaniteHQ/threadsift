import { expect, test } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { z } from "zod";

import { CONNECT_START_PATH } from "../src/core/contract/openrouter-contract.ts";
import { settingPath } from "../web/src/address.ts";
import { AI_TEXT } from "../web/src/ai-text.ts";
import type { AddressItems } from "./address-items.ts";
import { shownText, expectSetting, goToSetting } from "./screen-checks.ts";
import {
  cleanupHeldPastASignIn,
  signOutAnsweredAfterASignIn,
  unansweredSaveAfterASignOutElsewhere,
} from "./sign-out-flow.ts";
import { answersBeforeTheDrawing } from "./undrawn-flow.ts";

const aiSettings = (url: URL) => url.pathname === "/api/settings/ai";

const openRouter = (url: URL) => url.hostname === "openrouter.invalid";

async function offersConnect(route: Route): Promise<void> {
  if (route.request().method() !== "GET") {
    await route.fallback();

    return;
  }

  const response = await route.fetch();
  const view = z.record(z.string(), z.json()).parse(await response.json());

  await route.fulfill({ response, json: { ...view, connect: true } });
}

async function openRouterAnsweredInAnotherSetting(page: Page): Promise<void> {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  const { promise: reached, resolve: reach } = Promise.withResolvers<void>();

  await page.route(openRouter, (route) => route.abort());
  await page.route("**/api/settings/ai/models", (route) => route.abort());
  await page.route(aiSettings, offersConnect);
  await page.route(`**${CONNECT_START_PATH}`, async (route) => {
    reach();
    await held;
    await route.fulfill({
      status: 201,
      json: {
        authorizationUrl: "https://openrouter.invalid/auth",
        expiresAt: Date.now() + 600_000,
      },
    });
  });
  await page.goto(settingPath("ai"));
  await page
    .getByRole("combobox", { name: AI_TEXT.provider, exact: true })
    .selectOption("openrouter");
  await page.getByRole("textbox", { name: AI_TEXT.model }).fill("example/model");
  await page.locator("#ai").getByRole("button", { name: AI_TEXT.connect, exact: true }).click();
  await reached;
  await goToSetting(page, "backup");
  release();
  await expect(
    page.locator("#ai").getByText(AI_TEXT.connectReady, { exact: true }).first(),
  ).toBeAttached();
  await expectSetting(page, "backup");
  await goToSetting(page, "ai");
  await expect(shownText(page, AI_TEXT.connectReady, { exact: true })).toBeVisible();
  await page.unrouteAll();
}

export async function lateWork(page: Page, items: AddressItems, key: string): Promise<void> {
  await test.step("a sign-out that answers after the owner signed in again keeps the address, the new session and its Note draft", () =>
    signOutAnsweredAfterASignIn(page, items, key));
  await test.step("the cleanup of a sign-out that waits for the library lock past a new sign-in removes no Note draft", () =>
    cleanupHeldPastASignIn(page, key));
  await test.step("a Note save that was never answered does not come back after a sign-out in another tab", () =>
    unansweredSaveAfterASignOutElsewhere(page, items, key));
  await test.step("OpenRouter that answers after the owner went to another setting says so there and does not leave the app", () =>
    openRouterAnsweredInAnotherSetting(page));
  await answersBeforeTheDrawing(page);
}
