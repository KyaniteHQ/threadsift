import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { SETTINGS } from "../web/src/base/access-text.ts";
import { libraryPath } from "../web/src/base/address.ts";
import { PAGE } from "../web/src/base/pages.ts";
import { TOPICS } from "../web/src/base/text.ts";
import { THREAD_TITLE, THREAD_TOPIC } from "./reader-items.ts";
import { rows } from "./saved-page-flow.ts";
import type { Kept } from "./saved-page-flow.ts";
import { menuEntry, openOwnerMenu, setting, settingEntry } from "./screen-checks.ts";

const titled = (name: string): string => `${name}, Threadsift`;

async function fromMenu(page: Page, name: string, title = titled(name)): Promise<void> {
  await openOwnerMenu(page);
  await menuEntry(page, name).click();
  await expect(page).toHaveTitle(title);
}

async function openedWithOneList(page: Page): Promise<void> {
  const session = "**/api/session";
  const lists: Array<string> = [];

  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());

    if (pathname === "/api/v1/items") lists.push(search);
  });

  const listed = page.waitForRequest(
    (request) => new URL(request.url()).pathname === "/api/v1/items",
  );

  await page.route(session, async (route) => {
    await listed;
    await route.continue();
  });
  await page.goto("/");
  await expect(page.getByRole("main")).toContainText(THREAD_TITLE);
  await page.unroute(session);
  expect(lists).toHaveLength(1);
}

export async function everyPage(page: Page, kept: Readonly<Kept>): Promise<void> {
  const main = page.getByRole("main");

  await openedWithOneList(page);
  await page
    .getByRole("navigation", { name: TOPICS.label, exact: true })
    .getByRole("link", { name: THREAD_TOPIC, exact: true })
    .click();
  await expect(page).toHaveURL(libraryPath({ topic: catalogKey(THREAD_TOPIC) }));
  await expect(main).toContainText(THREAD_TITLE);
  await fromMenu(page, PAGE.highlights.label);
  await expect(main).toContainText(kept.quote);
  await expect(main).toContainText(kept.note);
  await fromMenu(page, PAGE.library.label, PAGE.library.title);
  await expect(rows(page).first()).toBeVisible();
  await fromMenu(page, PAGE.settings.label);
  await settingEntry(page, "tokens").click();

  const scopes = setting(page, "tokens").getByRole("group", {
    name: SETTINGS.scopesLabel,
    exact: true,
  });

  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeRead })).toBeChecked();
  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeDelete })).not.toBeChecked();
}
