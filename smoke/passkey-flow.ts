import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { OWNER_KEY, PASSKEY } from "../web/src/base/access-text.ts";
import { settingPath } from "../web/src/base/address.ts";
import { filled } from "../web/src/base/filled.ts";
import { libraryHeading, signIn, signOut } from "./access-flow.ts";

const NAME = "Smoke device";

async function withPasskeyDevice(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send("WebAuthn.enable");
  await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

export async function passkeyOnThisDevice(library: Page, key: string): Promise<void> {
  const page = await library.context().newPage();
  const home = new URL(library.url());
  home.hostname = "localhost";
  const settings = new URL(settingPath("owner-key"), home).href;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = page.getByLabel(PASSKEY.name, { exact: true });
  const fillKeyBeside = (control: Locator) =>
    page.locator("form", { has: control }).getByLabel(OWNER_KEY.title, { exact: true }).fill(key);

  await withPasskeyDevice(page);
  await page.goto(home.origin);
  await signIn(page, key);
  await page.goto(settings);
  await name.fill(NAME);
  await fillKeyBeside(name);
  await button(PASSKEY.add).click();
  const remove = button(filled(PASSKEY.removeNamed, { name: NAME }));
  await expect(remove).toBeVisible();

  await signOut(page);
  await button(PASSKEY.signIn).click();
  await expect(libraryHeading(page)).toBeVisible();

  await page.goto(settings);
  await remove.click();
  await fillKeyBeside(button(PASSKEY.removeConfirm));
  await button(PASSKEY.removeConfirm).click();
  await expect(remove).toHaveCount(0);
  await signOut(page);
  await expect(button(PASSKEY.signIn)).toHaveCount(0);
  await page.close();
}
