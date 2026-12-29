import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { SETTINGS } from "../web/src/base/access-text.ts";
import { topicItemsPath } from "../web/src/base/address.ts";
import { PAGE } from "../web/src/base/pages.ts";
import { topicLinkLabel } from "../web/src/base/text.ts";
import { IMPORT } from "../web/src/import/import-text.ts";
import { THREAD_TITLE, THREAD_TOPIC } from "./reader-items.ts";
import type { Kept } from "./saved-page-flow.ts";
import { mainPages, menuEntry, openOwnerMenu, setting, settingEntry } from "./screen-checks.ts";

const titled = (name: string): string => `${name}, Threadsift`;

async function fromMainPages(page: Page, name: string, title: string): Promise<void> {
  await mainPages(page).getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveTitle(title);
}

async function fromMenu(page: Page, name: string): Promise<void> {
  await openOwnerMenu(page);
  await menuEntry(page, name).click();
  await expect(page).toHaveTitle(titled(name));
}

async function openedWithOneList(page: Page): Promise<void> {
  const session = "**/api/session";
  const lists: Array<string> = [];

  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());

    if (pathname === "/api/items") lists.push(search);
  });

  const listed = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/items");

  await page.route(session, async (route) => {
    await listed;
    await route.continue();
  });
  await page.goto("/?view=all");
  await expect(page.getByRole("main")).toContainText(THREAD_TITLE);
  await page.unroute(session);
  expect(lists).toHaveLength(1);
}

export async function everyPage(page: Page, kept: Readonly<Kept>): Promise<void> {
  const main = page.getByRole("main");
  const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true });

  await openedWithOneList(page);
  await main
    .getByRole("link", { name: topicLinkLabel(THREAD_TOPIC) })
    .first()
    .click();
  await expect(page).toHaveURL(topicItemsPath(catalogKey(THREAD_TOPIC)));
  await expect(main).toContainText(THREAD_TITLE);
  await fromMainPages(page, PAGE.highlights.label, titled(PAGE.highlights.title));
  await expect(main).toContainText(kept.quote);
  await expect(main).toContainText(kept.note);
  await fromMainPages(page, PAGE.library.label, PAGE.library.title);
  await expect(main).toContainText(THREAD_TITLE);
  await fromMenu(page, PAGE.log.label);
  await expect(main).toContainText(THREAD_TITLE);
  await fromMenu(page, IMPORT.title);
  await expect(page.getByLabel(IMPORT.boxLabel, { exact: true })).toBeVisible();
  await fromMenu(page, PAGE["bot-setup"].label);
  await expect(heading(PAGE["bot-setup"].title)).toBeVisible();
  await fromMenu(page, PAGE.settings.label);
  await settingEntry(page, "tokens").click();

  const scopes = setting(page, "tokens").getByRole("group", {
    name: SETTINGS.scopesLabel,
    exact: true,
  });

  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeRead })).toBeChecked();
  await expect(scopes.getByRole("checkbox", { name: SETTINGS.scopeReddit })).not.toBeChecked();
}
