import { expect } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";

import { DEFAULTS, STORAGE_KEY } from "../design/system/settings.ts";
import { LookValuesSchema } from "../src/core/contract/look-contract.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { heldGet } from "./held-reads.ts";
import { closeSheet } from "./reading-progress-flow.ts";

const LOOK = "/api/settings/look";

export async function checkInitialLook(page: Page, browser: Browser): Promise<void> {
  const choices = async () => LookValuesSchema.parse(await (await page.request.get(LOOK)).json());
  await expect.poll(choices).toEqual({});
  expect((await page.request.patch(LOOK, { data: { theme: "dark" } })).ok()).toBe(true);
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ accent: "iris", theme: "sepia" }));
  }, STORAGE_KEY);
  const pending = heldGet();
  const path = `**${LOOK}`;
  await page.route(path, pending.hold);
  try {
    await page.reload();
    await pending.reached;
    await expect(page.locator(".app").first()).toHaveAttribute("data-theme", "sepia");
    await expect(page.locator(".app").first()).toHaveAttribute("data-accent", "iris");
    await expect(page.locator(".masthead .wordmark")).toBeVisible();
    await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
  } finally {
    pending.release();
    await page.unroute(path, pending.hold);
  }
  await expect(page.locator(".app").first()).toHaveAttribute("data-theme", "dark");
  await expect.poll(choices).toEqual({ theme: "dark", accent: "iris" });
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    await context.addCookies(await page.context().cookies());
    const other = await context.newPage();
    await other.goto("/");
    await expect(other.locator(".app").first()).toHaveAttribute("data-accent", "iris");
    await expect(other.locator(".app").first()).toHaveAttribute("data-theme", "dark");
  } finally {
    await context.close();
  }
  await page.getByRole("button", { name: "Look settings", exact: true }).first().click();
  await page.context().setOffline(true);
  try {
    await Promise.all([
      page.waitForEvent("requestfailed", {
        predicate: (request) =>
          request.method() === "PATCH" && new URL(request.url()).pathname === LOOK,
      }),
      page.getByRole("radio", { name: "Rust", exact: true }).check(),
    ]);
  } finally {
    await page.context().setOffline(false);
  }
  expect((await choices()).accent).toBe("iris");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Look settings", exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator(".app").first()).toHaveAttribute("data-accent", "rust");
  await expect.poll(choices).toMatchObject({ accent: "rust" });
  expect(
    (
      await page.request.patch(LOOK, { data: { theme: DEFAULTS.theme, accent: DEFAULTS.accent } })
    ).ok(),
  ).toBe(true);
  await page.reload();
  await expect(page.locator(".app").first()).toHaveAttribute("data-accent", DEFAULTS.accent);
}

export async function checkLegacyLook(page: Page): Promise<void> {
  const root = page.locator(".app").first();
  const pattern = "**/api/settings/look";
  await page.route(pattern, (route) => route.abort());
  try {
    await sequence(
      [
        { font: "plex", tags: "chips", comments: "rail", openAs: "sheet" },
        { font: "news", tags: "text", comments: "cards", openAs: "page" },
        { font: "brico", tags: "dots", comments: "lines" },
        { font: "inst" },
        { font: "mono" },
      ],
      async (legacy) => {
        await page.evaluate(
          ([key, stored]) => {
            localStorage.setItem(key, JSON.stringify(stored));
          },
          [
            STORAGE_KEY,
            { ...legacy, layout: "grid", style: "monocle", accent: "rust", density: "roomy" },
          ] as const,
        );
        await page.goto("/");
        await expect(root).toHaveAttribute("data-style", "library");
        await expect(root).toHaveAttribute("data-font", "library");
        await expect(root).toHaveCSS("--accent-hue", "42");
        await expect(root).toHaveAttribute("data-density", "compact");
        await expect(root).not.toHaveAttribute("data-tags");
        await expect(root).not.toHaveAttribute("data-comments");
        await expect(root).not.toHaveAttribute("data-open-as");
        if (legacy.openAs === "page") {
          await page.locator("article.it .it-open").first().click();
          await expect(page.locator("dialog.sheet:modal .rd-title:visible")).toBeVisible();
          await closeSheet(page);
          await expect(page).toHaveURL(/\/$/u);
        }
      },
    );
  } finally {
    await page.unroute(pattern);
  }
}

export async function checkOtherBrowserLook(other: Locator) {
  await expect(other).toHaveAttribute("data-style", "workbench");
  await expect(other).toHaveAttribute("data-font", "broadsheet");
  await expect(other).toHaveAttribute("data-hyphenation", "on");
  await expect(other).toHaveAttribute("data-justify", "on");
  await expect(other).toHaveAttribute("data-accent", "cobalt");
  await expect(other).toHaveAttribute("data-theme", "sepia");
  await expect(other).toHaveAttribute("data-layout", "list");
  await expect(other).toHaveAttribute("data-size", "medium");
}
