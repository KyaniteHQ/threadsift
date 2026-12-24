import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { IMPORT } from "../web/src/import-text.ts";
import { PAGE } from "../web/src/pages.ts";
import { PROPOSALS_PAGE, rejectLabel, rejectedAnnouncement } from "../web/src/proposals-text.ts";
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

export async function everyPage(page: Page, kept: Readonly<Kept>): Promise<void> {
  const main = page.getByRole("main");
  const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true });

  await page.goto("/?view=all");
  await fromMainPages(page, PAGE.index.label, titled(PAGE.index.title));
  await expect(main.getByRole("link", { name: THREAD_TOPIC })).toBeVisible();
  await fromMainPages(page, PAGE.highlights.label, titled(PAGE.highlights.title));
  await expect(main).toContainText(kept.quote);
  await expect(main).toContainText(kept.note);
  await fromMainPages(page, PAGE.library.label, PAGE.library.title);
  await expect(main).toContainText(THREAD_TITLE);
  await fromMenu(page, PROPOSALS_PAGE.masthead);
  await expect(heading(PROPOSALS_PAGE.title)).toBeVisible();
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

const OPEN = ProposalPageSchema.parse({
  proposals: [
    {
      id: 7001,
      kind: "tag-merge",
      state: "open",
      reason: "Both tags name copies of data.",
      failedRuns: 0,
      from: { id: 1, name: "backup", items: 1 },
      into: { id: 2, name: "backups", items: 4 },
    },
  ],
  checkedAt: 0,
  provider: true,
  next: null,
});

export async function rejectedProposal(page: Page): Promise<void> {
  const [proposal] = OPEN.proposals;

  if (proposal === undefined) throw new Error("One Proposal is listed");

  const decided: Array<string> = [];

  await page.route("**/api/proposals", (route) =>
    route.fulfill({
      json: { ...OPEN, proposals: decided.length === 0 ? OPEN.proposals : [] },
    }),
  );
  await page.route("**/api/proposals/7001/*", (route) => {
    decided.push(new URL(route.request().url()).pathname);

    return route.fulfill({ json: { state: "rejected" } });
  });
  await page.goto("/proposals");
  await page.getByRole("button", { name: rejectLabel(proposal), exact: true }).click();
  await expect
    .poll(() => decided, { message: "the route the Reject button calls" })
    .toEqual(["/api/proposals/7001/reject"]);
  await expect(page.getByText(rejectedAnnouncement(proposal), { exact: true })).toBeAttached();
  await expect(page.locator(".pr-row")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
}
