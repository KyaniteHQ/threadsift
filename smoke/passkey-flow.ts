import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { OWNER_KEY, PASSKEY } from "../web/src/base/access-text.ts";
import { settingPath } from "../web/src/base/address.ts";
import { filled } from "../web/src/base/filled.ts";
import { libraryHeading, signIn, signOut } from "./access-flow.ts";

const NAME = "Smoke device";
const UNNAMED = "Passkey";
const ASKED = "/api/login/passkey/challenge";

async function passkeyDevice(page: Page) {
  const client = await page.context().newCDPSession(page);
  await client.send("WebAuthn.enable");
  const { authenticatorId } = await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  return {
    held: async () => {
      const { credentials } = await client.send("WebAuthn.getCredentials", { authenticatorId });

      return credentials;
    },
    recognizesOwner: (isUserVerified: boolean) =>
      client.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified }),
  };
}

async function signedOutBeforeAutofill(page: Page): Promise<void> {
  const refused = page.waitForEvent("requestfailed", (request) => request.url().endsWith(ASKED));

  await page.route(`**${ASKED}`, (route) => route.abort(), { times: 1 });
  await signOut(page);
  await refused;
}

export async function passkeyOnThisDevice(library: Page, key: string): Promise<void> {
  const page = await library.context().newPage();
  const home = new URL(library.url());
  home.hostname = "localhost";
  const settings = new URL(settingPath("owner-key"), home).href;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = page.getByLabel(PASSKEY.name, { exact: true });
  const keyBeside = (control: Locator) =>
    page.locator("form", { has: control }).getByLabel(OWNER_KEY.title, { exact: true });
  const add = async (typedKey: string) => {
    await keyBeside(button(PASSKEY.add)).fill(typedKey);
    await button(PASSKEY.add).click();
  };
  const rowOf = (text: string) => page.getByRole("listitem").filter({ hasText: text });

  const device = await passkeyDevice(page);
  await page.goto(home.origin);
  await signIn(page, key);
  await page.goto(settings);
  await add("wrong");
  await expect(page.getByText(OWNER_KEY.currentWrong)).toBeVisible();
  expect(await device.held(), "the passkeys of a device that was not asked").toEqual([]);
  await add(key);
  await expect(rowOf(UNNAMED)).toBeVisible();
  await button(filled(PASSKEY.renameNamed, { name: UNNAMED })).click();
  await name.fill(NAME);
  await button(PASSKEY.renameSave).click();
  await expect(rowOf(NAME)).toBeVisible();
  await add(key);
  await expect(page.getByText(PASSKEY.already)).toBeVisible();

  await signedOutBeforeAutofill(page);
  await device.recognizesOwner(false);
  await button(PASSKEY.signIn).click();
  await expect(page.getByText(PASSKEY.stopped)).toBeVisible();
  await device.recognizesOwner(true);
  await page.reload();
  await expect(
    libraryHeading(page),
    "the library opened from the browser's autofill",
  ).toBeVisible();

  await signedOutBeforeAutofill(page);
  await button(PASSKEY.signIn).click();
  await expect(libraryHeading(page)).toBeVisible();

  await page.goto(settings);
  await button(filled(PASSKEY.removeNamed, { name: NAME })).click();
  await page
    .locator("form", { has: button(PASSKEY.removeConfirm) })
    .getByRole("button", { name: PASSKEY.otherWay, exact: true })
    .click();
  await expect(rowOf(NAME)).toHaveCount(0);
  expect(await device.held(), "the passkeys left on the device").toEqual([]);
  await signOut(page);
  await expect(button(PASSKEY.signIn)).toHaveCount(0);
  await page.close();
}
