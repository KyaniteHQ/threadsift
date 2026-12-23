import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import { settingPath } from "../web/src/address.ts";
import { MODEL_LAYOUTS } from "../web/src/database-storage.ts";
import { afterTwoFrames } from "./reader-side-items.ts";
import { goToSetting, setting } from "./screen-checks.ts";

const modelLayouts = (page: Page): Promise<ReadonlyArray<string>> =>
  page.evaluate(
    (prefix) =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith(prefix))
        .map(([, layouts]) => String(layouts)),
    MODEL_LAYOUTS,
  );

export async function modelLayoutStays(page: Page): Promise<void> {
  await page.route("**/api/settings/ai", async (route) => {
    const response = await route.fetch();
    const view = AiSettingsViewSchema.parse(await response.json());

    await route.fulfill({
      response,
      json: {
        ...view,
        key: "saved",
        settings: { family: "http", provider: "anthropic", baseUrl: "", model: "model-b" },
        recommendations: {},
      },
    });
  });
  await page.route("**/api/settings/ai/models", (route) =>
    route.fulfill({
      json: {
        kind: "listed",
        source: "provider",
        models: [{ id: "model-a" }, { id: "model-b" }, { id: "model-c" }],
      },
    }),
  );
  await page.goto(settingPath("ai"));
  await expect(
    setting(page, "ai").getByRole("radio", { name: "model-c", exact: true }),
  ).toBeVisible();
  await expect.poll(() => modelLayouts(page)).toHaveLength(1);

  const before = await modelLayouts(page);

  await goToSetting(page, "look");
  await afterTwoFrames(page);
  expect(await modelLayouts(page)).toEqual(before);
  await goToSetting(page, "ai");
  await expect(
    setting(page, "ai").getByRole("radio", { name: "model-c", exact: true }),
  ).toBeVisible();
  expect(await modelLayouts(page)).toEqual(before);
  await page.unrouteAll();
}
