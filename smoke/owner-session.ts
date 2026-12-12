import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

import { setUp, signIn } from "./access-flow.ts";
import { watchContext } from "./document-checks.ts";
import { removeOwnItems } from "./saved-item.ts";

const keyFile = () => join(base.info().project.outputDir, "owner-key");

export const test = base.extend<{ ownItems: void }>({
  ownItems: [
    async ({ page }, use) => {
      await use();
      await removeOwnItems(page.request);
    },
    { auto: true },
  ],
});

export async function storeOwnerKey(key: string): Promise<void> {
  await mkdir(dirname(keyFile()), { recursive: true });
  await writeFile(keyFile(), key, { mode: 0o600 });
}

async function storedOwnerKey(): Promise<string | null> {
  try {
    return await readFile(keyFile(), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

export async function startScenario(page: Page): Promise<(page: Page) => Promise<void>> {
  const expectNoCspViolations = await watchContext(page.context());
  const key = await storedOwnerKey();

  await base.step("sign in as the owner of the Instance", async () => {
    if (key === null) {
      await storeOwnerKey(await setUp(page));
      return;
    }

    await page.goto("/");
    await signIn(page, key);
  });

  return expectNoCspViolations;
}
