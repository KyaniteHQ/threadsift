import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { INDEX_PAGE } from "../web/src/index-text.ts";
import { LOG_PAGE } from "../web/src/log-text.ts";
import {
  PHONE,
  atPhoneWidth,
  expectTarget,
  mainPages,
  menuButton,
  openInstanceSettings,
  openOwnerMenu,
} from "./screen-checks.ts";

const PLACES = ["Library", INDEX_PAGE.masthead, HIGHLIGHTS_PAGE.masthead];

const ENTRIES = [
  "Today",
  "Proposals",
  LOG_PAGE.masthead,
  "Import",
  "Bot setup",
  "Settings",
  SETTINGS.signOut,
];

const TWO_OPEN = ProposalPageSchema.parse({
  proposals: ["Caches", "Queues"].map((name, id) => ({
    id,
    kind: "overview-gap",
    state: "open",
    topic: { key: name.toLowerCase(), name, uncovered: 1, items: 2 },
  })),
  checkedAt: null,
  provider: true,
  next: null,
});

const banner = (page: Page) => page.getByRole("banner");

async function menuLeadsToThePages(page: Page): Promise<void> {
  const host = new URL(page.url()).host;

  await page.goto("/");
  await expect(banner(page)).toHaveCount(1);
  await expect(banner(page)).not.toContainText(host);
  await expect(mainPages(page).getByRole("link")).toHaveText(PLACES);
  await openOwnerMenu(page);
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(ENTRIES);
  await page.keyboard.press("Escape");
  await expect(menuButton(page)).toBeFocused();
  await openInstanceSettings(page);
  await expect(page).toHaveURL(/\/settings$/u);
  await expect(banner(page)).toHaveCount(1);
}

async function placesOnAPhone(page: Page): Promise<void> {
  await page.goto("/log");

  const inBanner = banner(page).getByRole("navigation");

  await expect(inBanner).toBeVisible();
  await atPhoneWidth(page, async () => {
    const places = mainPages(page);
    const links = places.getByRole("link");

    await expect(places).toHaveCount(1);
    await expect(inBanner).toHaveCount(0);
    await expect(links).toHaveText(PLACES);
    await Promise.all((await links.all()).map((link) => expectTarget(link)));

    const box = await places.boundingBox();

    expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(PHONE.height);
    expect(box?.width).toBe(PHONE.width);

    await links.nth(1).click();
    await expect(page).toHaveURL(/\/topics$/u);
    await expect(links.nth(1)).toHaveAttribute("aria-current", "page");
    await expect(links.first()).not.toHaveAttribute("aria-current");
  });
}

const proposalReads = (url: URL) => url.pathname === "/api/proposals";

async function noticeOfProposals(page: Page): Promise<void> {
  const notice = banner(page).getByRole("link", { name: "2 proposals", exact: true });

  await page.goto("/");
  await expect(menuButton(page)).toHaveAccessibleName("Menu");
  await expect(notice).toHaveCount(0);
  await page.route(proposalReads, (route) => route.fulfill({ json: TWO_OPEN }));
  await page.goto("/");
  await expect(notice).toBeVisible();
  await page.goto("/topics");
  await atPhoneWidth(page, async () => {
    await expect(notice).toBeHidden();
    await expect(menuButton(page)).toHaveAccessibleName("Menu, 2 proposals");
  });
  await notice.click();
  await expect(page).toHaveURL(/\/proposals$/u);
  await page.unroute(proposalReads);
}

export async function placesFlow(page: Page): Promise<void> {
  await menuLeadsToThePages(page);
  await placesOnAPhone(page);
  await noticeOfProposals(page);
}
