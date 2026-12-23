import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { settingPath } from "../web/src/address.ts";
import { filled } from "../web/src/filled.ts";
import { GITHUB_TEXT } from "../web/src/github-text.ts";
import { modelLayoutStays } from "./model-layout-flow.ts";
import {
  goToSetting,
  pastAnnouncements,
  setting,
  shownText,
  spokenSoFar,
  watchSpoken,
} from "./screen-checks.ts";

const TYPED_BUDGET = "7";

const TOKEN_NAME = "Kept while hidden";

async function withToken(page: Page, act: (id: number) => Promise<void>): Promise<void> {
  const answer = await page.request.post("/api/tokens", { data: { name: TOKEN_NAME } });
  const { token } = CreatedTokenResponseSchema.parse(await answer.json());

  try {
    await act(token.id);
  } finally {
    await page.request.delete(`/api/tokens/${String(token.id)}`);
  }
}

async function typedTextStays(page: Page): Promise<void> {
  await withToken(page, async () => {
    const budget = setting(page, "tokens").getByRole("group", {
      name: filled(SETTINGS.budgetChangeNamed, { name: TOKEN_NAME }),
      exact: true,
    });
    const field = budget.getByLabel(SETTINGS.budgetLabel, { exact: true });

    await page.goto(settingPath("tokens"));
    await setting(page, "tokens")
      .getByRole("button", {
        name: filled(SETTINGS.budgetChangeNamed, { name: TOKEN_NAME }),
        exact: true,
      })
      .click();
    await field.fill(TYPED_BUDGET);
    await goToSetting(page, "github");
    await page.keyboard.press("Escape");
    await goToSetting(page, "tokens");
    await expect(field).toHaveValue(TYPED_BUDGET);
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
  });
}

async function hiddenFailureIsNotSpoken(page: Page): Promise<void> {
  const github = setting(page, "github");
  const failure = page.locator("#github").getByText(GITHUB_TEXT.saveFailed, { exact: true });
  const reached = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  const body = page.locator("body");

  await page.route("**/api/settings/github", async (route) => {
    reached.resolve();
    await held.promise;
    await route.abort();
  });
  await goToSetting(page, "github");
  await github.getByLabel(GITHUB_TEXT.fieldLabel, { exact: true }).fill("a-made-up-smoke-token");
  await github.getByRole("button", { name: GITHUB_TEXT.save, exact: true }).click();
  await reached.promise;
  await goToSetting(page, "look");
  await watchSpoken(body);
  held.resolve();
  await expect(failure.first()).toBeAttached();
  await pastAnnouncements(page);
  await goToSetting(page, "github");
  await expect(shownText(github, GITHUB_TEXT.saveFailed, { exact: true })).toBeVisible();
  await pastAnnouncements(page);
  expect((await spokenSoFar(body)).join(" ")).not.toContain(GITHUB_TEXT.saveFailed);
  await page.unroute("**/api/settings/github");
}

export async function hiddenSettings(page: Page): Promise<void> {
  const other = await page.context().newPage();

  await other.clock.install();
  await typedTextStays(other);
  await hiddenFailureIsNotSpoken(other);
  await modelLayoutStays(other);
  await other.close();
}
