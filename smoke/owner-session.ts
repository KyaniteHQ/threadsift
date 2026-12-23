import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

import { setUp, signIn } from "./access-flow.ts";
import { watchContext } from "./document-checks.ts";
import { OWNER_KEY_FOLDER } from "./owner-key-folder.ts";
import { removeOwnItems } from "./saved-item.ts";

const REQUEST_DEADLINE_MS = 30_000;

function keyFile(): string {
  const folder = process.env[OWNER_KEY_FOLDER];
  if (folder === undefined) {
    throw new Error(`${OWNER_KEY_FOLDER} is unset: run through Playwright's config`);
  }
  return join(folder, "owner-key");
}

export const test = base.extend<{ ownItems: void }>({
  ownItems: [
    async ({ page, playwright }, use) => {
      await use();
      await using request = await playwright.request.newContext({
        storageState: { cookies: await page.context().cookies(), origins: [] },
        timeout: REQUEST_DEADLINE_MS,
      });
      await removeOwnItems(page.request, request);
    },
    { auto: true },
  ],
});

export async function storeOwnerKey(key: string): Promise<void> {
  await writeFile(keyFile(), key, { mode: 0o600 });
}

export async function storedOwnerKey(): Promise<string | null> {
  try {
    return await readFile(keyFile(), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

export async function ownerKey(): Promise<string> {
  const key = await storedOwnerKey();

  if (key === null) throw new Error("No scenario has set up the Instance yet");

  return key;
}

export async function startScenario(page: Page): Promise<(page: Page) => Promise<void>> {
  const expectNoCspViolations = await watchContext(page.context());
  const key = await storedOwnerKey();

  await base.step("sign in as the owner of the Instance", async () => {
    if (key === null) {
      await storeOwnerKey(await setUp(page));
      return;
    }

    await page.goto("/?view=all");
    await signIn(page, key);
  });

  return expectNoCspViolations;
}
