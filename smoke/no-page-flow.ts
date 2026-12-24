import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { LOG_PAGE } from "../web/src/log-text.ts";
import { NO_PAGE, RETRY_LABEL } from "../web/src/text.ts";
import { libraryHeading } from "./access-flow.ts";

const LOG_CHUNK = "**/assets/LogPage-*.js";

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

const tryAgain = (page: Page) => page.getByRole("main").getByRole("button");

export async function unreachableInstance(page: Page): Promise<void> {
  await page.route("**/api/session", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(NO_PAGE.unreachable);
  await expect(heading(page, NO_PAGE.unreachable)).toBeVisible();
  await expect(page.getByRole("banner").getByRole("navigation")).toHaveCount(0);
  await expect(tryAgain(page)).toHaveText(RETRY_LABEL);
  await page.unroute("**/api/session");
  await tryAgain(page).click();
  await expect(libraryHeading(page)).toBeVisible();
}

export async function pageNotLoaded(page: Page): Promise<void> {
  await page.route(LOG_CHUNK, (route) => route.abort());
  await page.goto("/log");
  await expect(heading(page, NO_PAGE.notLoaded)).toBeFocused();
  await expect(page.getByRole("banner").getByRole("navigation")).toBeVisible();
  await expect(tryAgain(page)).toHaveText(RETRY_LABEL);
  await page.unroute(LOG_CHUNK);
  await tryAgain(page).click();
  await expect(heading(page, LOG_PAGE.title)).toBeVisible();
}
