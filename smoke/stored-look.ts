import { readFile } from "node:fs/promises";

import { expect } from "@playwright/test";
import type { Browser, BrowserContextOptions, Locator, Page } from "@playwright/test";

import { DEFAULTS, STORAGE_KEY } from "../design/system/settings.ts";
import { LookValuesSchema } from "../src/core/contract/look-contract.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { systemCss } from "../tools/system-css.ts";
import { LOOK_SETTINGS_LABEL, NOT_SAVED } from "../web/src/text.ts";
import { heldGet } from "./held-reads.ts";
import { closeSheet } from "./reading-progress-flow.ts";

const LOOK = "/api/settings/look";
const PREVIOUS_ENTRY = "threadsift.pending-look.library.1700000000000000-1-1";
const LIGHT_TEXT = "rgb(36, 30, 43)";
const DARK_TEXT = "rgb(245, 241, 250)";

const storedLook = async (page: Page) =>
  LookValuesSchema.parse(await (await page.request.get(LOOK)).json());

const opener = (page: Page) =>
  page.getByRole("button", { name: LOOK_SETTINGS_LABEL, exact: true }).first();

const lookPanel = (page: Page) =>
  page.getByRole("dialog", { name: LOOK_SETTINGS_LABEL, exact: true });

const pick = (page: Page, name: string) =>
  lookPanel(page).getByRole("radio", { name, exact: true }).check();

async function whileOffline(page: Page, act: () => Promise<void>): Promise<void> {
  await page.context().setOffline(true);
  try {
    await act();
  } finally {
    await page.context().setOffline(false);
  }
}

const failedLookWrite = (page: Page) =>
  page.waitForEvent("requestfailed", {
    predicate: (request) =>
      request.method() === "PATCH" && new URL(request.url()).pathname === LOOK,
  });

export async function checkInitialLook(page: Page, browser: Browser): Promise<void> {
  const root = page.locator(".app").first();
  await expect.poll(() => storedLook(page)).toEqual({});
  expect((await page.request.patch(LOOK, { data: { theme: "dark" } })).ok()).toBe(true);
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ width: "wide", theme: "sepia" }));
  }, STORAGE_KEY);
  const pending = heldGet();
  const path = `**${LOOK}`;
  await page.route(path, pending.hold);
  try {
    await page.reload();
    await pending.reached;
    await expect(root).toHaveAttribute("data-theme", "sepia");
    await expect(root).toHaveAttribute("data-width", "wide");
    await expect(page.locator(".masthead .wordmark")).toBeVisible();
    await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
  } finally {
    pending.release();
    await page.unroute(path, pending.hold);
  }
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => storedLook(page)).toEqual({ theme: "dark", width: "wide" });
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    await context.addCookies(await page.context().cookies());
    const other = await context.newPage();
    await other.goto("/");
    await expect(other.locator(".app").first()).toHaveAttribute("data-width", "wide");
    await expect(other.locator(".app").first()).toHaveAttribute("data-theme", "dark");
  } finally {
    await context.close();
  }
  await opener(page).click();
  await whileOffline(page, async () => {
    await Promise.all([failedLookWrite(page), pick(page, "Narrow")]);
  });
  expect((await storedLook(page)).width).toBe("wide");
  await expect(lookPanel(page).getByRole("alert")).toHaveCount(0);
  await page.reload();
  await expect(opener(page)).toBeVisible();
  await expect(root).toHaveAttribute("data-width", "narrow");
  await expect.poll(() => storedLook(page)).toMatchObject({ width: "narrow" });
  const { theme, width } = DEFAULTS;
  expect((await page.request.patch(LOOK, { data: { theme, width } })).ok()).toBe(true);
  await page.reload();
  await expect(root).toHaveAttribute("data-width", width);
}

export async function checkLegacyLook(page: Page): Promise<void> {
  const root = page.locator(".app").first();
  const pattern = `**${LOOK}`;
  await page.route(pattern, (route) => route.abort());
  try {
    await sequence(
      [
        { font: "plex", tags: "chips", comments: "rail", openAs: "sheet" },
        { font: "news", tags: "text", comments: "cards", openAs: "page" },
        { font: "atkinson", accent: "rust", density: "comfortable", justify: "on" },
      ],
      async (legacy) => {
        await page.evaluate(
          ([key, stored, entry]) => {
            localStorage.setItem(key, JSON.stringify(stored));
            localStorage.setItem(entry, JSON.stringify({ theme: "dark", style: "broadsheet" }));
          },
          [
            STORAGE_KEY,
            {
              ...legacy,
              layout: "grid",
              style: "workbench",
              hyphenation: "on",
              theme: "sepia",
              width: "narrow",
              images: "off",
              size: "large",
              sort: "saved-oldest",
            },
            PREVIOUS_ENTRY,
          ] as const,
        );
        await page.goto("/");
        await expect(root).toHaveAttribute("data-style", "marker");
        await expect(root).toHaveAttribute("data-theme", "sepia");
        await expect(root).toHaveAttribute("data-width", "narrow");
        await expect(root).toHaveAttribute("data-images", "off");
        await expect(root).toHaveAttribute("data-size", "large");
        await expect(root).toHaveAttribute("data-sort", "saved-oldest");
        await sequence(
          ["font", "accent", "density", "hyphenation", "justify", "tags", "comments", "open-as"],
          (gone) => expect(root).not.toHaveAttribute(`data-${gone}`),
        );
        expect(await page.evaluate((entry) => localStorage.getItem(entry), PREVIOUS_ENTRY)).toBe(
          null,
        );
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
    await page.evaluate((key) => {
      localStorage.removeItem(key);
    }, STORAGE_KEY);
    await page.reload();
  }
}

export async function checkRefusedStyle(page: Page): Promise<void> {
  const root = page.locator(".app").first();
  const pattern = `**${LOOK}`;
  await page.route(pattern, async (route) => {
    const refused = route.request().postData()?.includes('"style"') ?? false;
    await (refused ? route.fulfill({ status: 400, json: { error: "invalid" } }) : route.fallback());
  });
  try {
    await opener(page).click();
    await pick(page, "Ink");
    await pick(page, "Dark");
    await expect.poll(() => storedLook(page)).toMatchObject({ theme: "dark", style: "marker" });
    await expect(lookPanel(page).getByRole("alert")).toHaveCount(0);
    await page.reload();
    await expect(root).toHaveAttribute("data-style", "ink");
    await expect(root).toHaveAttribute("data-theme", "dark");
  } finally {
    await page.unroute(pattern);
  }
  await page.reload();
  await expect.poll(() => storedLook(page)).toMatchObject({ theme: "dark", style: "ink" });
}

export async function checkFullStorage(page: Page): Promise<void> {
  const line = lookPanel(page).getByRole("alert");
  await opener(page).click();
  await page.evaluate(() => {
    let size = 1_048_576;
    let count = 0;
    while (size >= 1) {
      try {
        localStorage.setItem(`full.${String(count)}`, "x".repeat(size));
        count += 1;
      } catch {
        size = Math.floor(size / 2);
      }
    }
  });
  try {
    await whileOffline(page, async () => {
      await Promise.all([failedLookWrite(page), pick(page, "Sepia")]);
      await expect(line).toHaveText(NOT_SAVED.theme);
      await expect(page.locator(".app").first()).toHaveAttribute("data-theme", "sepia");
    });
    expect(await storedLook(page)).toMatchObject({ theme: "dark" });
    await pick(page, "Light");
    await expect(line).toHaveCount(0);
    await expect.poll(() => storedLook(page)).toMatchObject({ theme: "light" });
    await expect(line).toHaveCount(0);
  } finally {
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("full.")) localStorage.removeItem(key);
      }
    });
    await page.keyboard.press("Escape");
  }
}

const drawnBy = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("p");
    probe.style.color = "var(--text)";
    probe.style.fontFamily = "var(--f-display)";
    (document.querySelector(".app") ?? document.body).append(probe);
    const { color, fontFamily } = getComputedStyle(probe);
    probe.remove();
    return { color, face: fontFamily.split(",")[0]?.replaceAll('"', "") };
  });

export async function checkFirstPaint(page: Page, browser: Browser): Promise<void> {
  const baseURL = new URL(page.url()).origin;
  const cases: ReadonlyArray<
    Readonly<{ cache: string | null; blocked?: boolean; dark: boolean; text: string }>
  > = [
    { cache: null, dark: true, text: LIGHT_TEXT },
    { cache: "{broken", dark: true, text: LIGHT_TEXT },
    { cache: null, blocked: true, dark: true, text: LIGHT_TEXT },
    { cache: JSON.stringify({ theme: "system" }), dark: true, text: DARK_TEXT },
    { cache: JSON.stringify({ theme: "system" }), dark: false, text: LIGHT_TEXT },
  ];
  await sequence(cases, async ({ cache, blocked = false, dark, text }) => {
    const options: BrowserContextOptions = { baseURL, colorScheme: dark ? "dark" : "light" };
    const context = await browser.newContext(options);
    try {
      await context.addInitScript(
        ([key, stored, isBlocked]) => {
          if (stored !== null) localStorage.setItem(key, stored);
          if (isBlocked) {
            Object.defineProperty(window, "localStorage", {
              get: () => {
                throw new Error("blocked");
              },
            });
          }
        },
        [STORAGE_KEY, cache, blocked] as const,
      );
      await context.route(/\/assets\/index-[^/]+\.js$/u, (route) => route.abort());
      const first = await context.newPage();
      await first.goto("/");
      await expect(first.locator("html")).toHaveAttribute("data-style", "marker");
      await expect(first.locator("#root")).toBeEmpty();
      expect(await drawnBy(first)).toEqual({ color: text, face: "Besley Variable" });
    } finally {
      await context.close();
    }
  });
}

export async function checkExtensionPages(browser: Browser): Promise<void> {
  const css = systemCss();
  await sequence(["popup", "options"], async (name) => {
    const html = await readFile(`extension/entrypoints/${name}/index.html`, "utf8");
    await sequence(["light", "dark"] as const, async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const page = await context.newPage();
        await page.setContent(html.replace(/<script[\s\S]*?<\/script>/u, ""));
        await page.addStyleTag({ content: css });
        expect(await drawnBy(page)).toEqual({
          color: colorScheme === "dark" ? DARK_TEXT : LIGHT_TEXT,
          face: "Besley Variable",
        });
      } finally {
        await context.close();
      }
    });
  });
}

export async function checkOtherBrowserLook(other: Locator) {
  await expect(other).toHaveAttribute("data-style", "desk");
  await expect(other).toHaveAttribute("data-theme", "sepia");
  await expect(other).toHaveAttribute("data-width", "narrow");
  await expect(other).toHaveAttribute("data-images", "off");
  await expect(other).toHaveAttribute("data-layout", "list");
  await expect(other).toHaveAttribute("data-size", "medium");
}
