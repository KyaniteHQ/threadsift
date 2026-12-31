import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";

import { OWNER_KEY_PATTERN } from "../src/core/contract/access-contract.ts";
import { SETUP_CODE_MIN } from "../src/core/contract/setup-code.ts";
import { LOGIN, OWNER_KEY, SETTINGS, SETUP } from "../web/src/base/access-text.ts";
import { LIBRARY_LINK } from "../web/src/base/text.ts";
import { menuEntry, openOwnerMenu } from "./screen-checks.ts";

const SETUP_CODE = z.string().min(SETUP_CODE_MIN).parse(process.env["SETUP_CODE"]);

export const libraryHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: LIBRARY_LINK, exact: true });

const ownerKeyField = (page: Page) => page.getByLabel(OWNER_KEY.title, { exact: true });

export async function setUp(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByLabel(SETUP.codeLabel, { exact: true }).fill(SETUP_CODE);
  await page.getByRole("button", { name: SETUP.create, exact: true }).click();
  const reveal = page.getByRole("code").filter({ hasText: OWNER_KEY_PATTERN });
  await expect(reveal).toBeVisible();
  const key = await reveal.innerText();
  await page.getByLabel(OWNER_KEY.keySaved, { exact: true }).check();
  await page.getByRole("button", { name: SETUP.continue, exact: true }).click();
  await expect(reveal).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: SETUP.startTitle, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: SETUP.startEmpty, exact: true }).click();
  await expect(libraryHeading(page)).toBeVisible();
  return key;
}

export async function signIn(page: Page, key: string): Promise<void> {
  await ownerKeyField(page).fill(key);
  await page.getByRole("button", { name: LOGIN.signIn, exact: true }).click();
  await expect(libraryHeading(page)).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await openOwnerMenu(page);
  await menuEntry(page, SETTINGS.signOut).click();
  await expect(page).toHaveTitle("Sign in to Threadsift");
}

export async function signOutAndIn(page: Page, key: string): Promise<void> {
  const session = await page.context().cookies();

  expect(session, "the session cookie").toEqual([
    expect.objectContaining({ httpOnly: true, secure: true, sameSite: "Lax" }),
  ]);
  await signOut(page);
  await page.context().addCookies(session);
  expect(
    (await page.request.get("/api/v1/items")).status(),
    "the session cookie of before the sign out",
  ).toBe(401);
  await page.context().clearCookies();
  await signIn(page, key);
}
