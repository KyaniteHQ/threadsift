import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import {
  PROPOSALS_PAGE,
  acceptLabel,
  acceptedAnnouncement,
  proposalsEmptyLine,
  rejectLabel,
  rejectedAnnouncement,
} from "../web/src/proposals-text.ts";
import { AI_SETTINGS_LINK, helpName } from "../web/src/text.ts";
import { afterTwoFrames } from "./reader-side-items.ts";
import { atPhoneWidth, expectNoSidewaysScroll, openFromMenu } from "./screen-checks.ts";

const MERGE = {
  kind: "tag-merge",
  state: "open",
  reason: "Both tags name copies of data.",
  failedRuns: 0,
} as const;

const OPEN = ProposalPageSchema.parse({
  proposals: [
    {
      ...MERGE,
      id: 7001,
      from: { id: 1, name: "backup", items: 1 },
      into: { id: 2, name: "backups", items: 4 },
    },
    {
      ...MERGE,
      id: 7002,
      from: { id: 3, name: "key caps", items: 1 },
      into: { id: 4, name: "keycaps", items: 2 },
    },
  ],
  checkedAt: 0,
  provider: true,
  next: null,
});

const [KEPT_APART, MERGED] = OPEN.proposals;

async function decideTwo(page: Page): Promise<void> {
  if (KEPT_APART === undefined || MERGED === undefined) throw new Error("Two Proposals are listed");

  const decided = new Set<number>();
  const decide = (id: number, state: string) =>
    page.route(`**/api/proposals/${String(id)}/*`, (route) => {
      decided.add(id);

      return route.fulfill({ json: { state } });
    });

  await page.route("**/api/proposals", (route) =>
    route.fulfill({
      json: { ...OPEN, proposals: OPEN.proposals.filter(({ id }) => !decided.has(id)) },
    }),
  );
  await decide(KEPT_APART.id, "rejected");
  await decide(MERGED.id, "done");
  await page.goto("/proposals");

  const rows = page.locator(".pr-row");

  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: rejectLabel(KEPT_APART), exact: true }).click();
  await expect(page.getByText(rejectedAnnouncement(KEPT_APART), { exact: true })).toBeAttached();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: acceptLabel(MERGED), exact: true }).click();
  await expect(page.getByText(acceptedAnnouncement(MERGED), { exact: true })).toBeAttached();
  await expect(rows).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
}

async function helpStaysAfterATap(page: Page): Promise<void> {
  const context = await page
    .context()
    .browser()
    ?.newContext({
      baseURL: new URL(page.url()).origin,
      storageState: await page.context().storageState(),
      hasTouch: true,
    });

  if (context === undefined) throw new Error("The smoke page has no browser");

  try {
    const touched = await context.newPage();
    const shown = touched.getByText(PROPOSALS_PAGE.help, { exact: true });

    await touched.goto("/proposals");
    await touched.getByRole("button", { name: helpName(PROPOSALS_PAGE.title), exact: true }).tap();
    await expect(shown).toHaveCount(2);
    await afterTwoFrames(touched);
    await expect(shown).toHaveCount(2);
    await touched.getByRole("heading", { level: 1 }).tap();
    await expect(shown).toHaveCount(1);
  } finally {
    await context.close();
  }
}

export async function proposalsFlow(page: Page): Promise<void> {
  await openFromMenu(page, PROPOSALS_PAGE.masthead);
  await expect(page).toHaveURL(/\/proposals$/u);
  await expect(page).toHaveTitle("Proposals, Threadsift");
  await expect(
    page.getByRole("heading", { level: 1, name: PROPOSALS_PAGE.title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: PROPOSALS_PAGE.emptyHeading, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(proposalsEmptyLine(false, null), { exact: true })).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: AI_SETTINGS_LINK, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: helpName(PROPOSALS_PAGE.title), exact: true }),
  ).toHaveAccessibleDescription(PROPOSALS_PAGE.help);
  await expect(page.locator(".pr-row")).toHaveCount(0);

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: PROPOSALS_PAGE.title, exact: true }),
  ).toBeVisible();

  await atPhoneWidth(page, async () => {
    await page.goto("/proposals/");
    await expect(
      page.getByRole("heading", { name: PROPOSALS_PAGE.emptyHeading, exact: true }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
  await decideTwo(page);
  await helpStaysAfterATap(page);
}
