import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { OWNER_KEY, PASSKEY } from "../web/src/base/access-text.ts";
import { settingPath } from "../web/src/base/address.ts";
import { filled } from "../web/src/base/filled.ts";
import { libraryHeading, signIn, signOut } from "./access-flow.ts";

const NAME = "Smoke device";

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
    await name.fill(NAME);
    await keyBeside(name).fill(typedKey);
    await button(PASSKEY.add).click();
  };

  const device = await passkeyDevice(page);
  await page.goto(home.origin);
  await signIn(page, key);
  await page.goto(settings);
  await add("wrong");
  await expect(page.getByText(OWNER_KEY.currentWrong)).toBeVisible();
  expect(await device.held(), "the passkeys of a device that was not asked").toEqual([]);
  await add(key);
  const row = page.getByRole("listitem").filter({ hasText: NAME });
  await expect(row).toBeVisible();
  await add(key);
  await expect(page.getByText(PASSKEY.already)).toBeVisible();

  await signOut(page);
  await device.recognizesOwner(false);
  await button(PASSKEY.signIn).click();
  await expect(page.getByText(PASSKEY.stopped)).toBeVisible();
  await device.recognizesOwner(true);
  await button(PASSKEY.signIn).click();
  await expect(libraryHeading(page)).toBeVisible();

  await page.goto(settings);
  await button(filled(PASSKEY.removeNamed, { name: NAME })).click();
  await keyBeside(button(PASSKEY.removeConfirm)).fill(key);
  await button(PASSKEY.removeConfirm).click();
  await expect(row).toHaveCount(0);
  await signOut(page);
  await expect(button(PASSKEY.signIn)).toHaveCount(0);
  await page.close();
}
