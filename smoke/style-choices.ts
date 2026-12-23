import { expect } from "@playwright/test";
import type { Browser, CDPSession, Page } from "@playwright/test";

import { LOOK_ROWS, STYLE } from "../design/system/settings-table.ts";
import { DEFAULTS, STORAGE_KEY } from "../design/system/settings.ts";
import { knownLook, LookRecord } from "../src/core/contract/look-contract.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { pixelsOf } from "../web/src/css-length.ts";
import { withSlowNetwork } from "./layout-shift-flow.ts";
import { pickLayout } from "./screen-checks.ts";
import {
  checkExtensionPages,
  checkFirstPaint,
  checkFullStorage,
  checkLegacyLook,
  checkOtherBrowserLook,
  checkRefusedStyle,
} from "./stored-look.ts";

const DISPLAY_FACES = {
  marker: "Besley Variable",
  desk: "Cutive",
  ink: "Libre Caslon Condensed Variable",
  field: "National Park Variable",
  gallery: "Belleza",
  "reading-room": "Literata Variable",
} as const;

export async function checkTextWidth(page: Page): Promise<void> {
  const panel = page.getByRole("dialog", { name: "Look settings", exact: true });
  const reader = page.locator(".reader");
  const column = reader.locator(".rd-col");
  const widthAt = async (name: string) => {
    await panel
      .getByRole("radiogroup", { name: "Text width" })
      .getByRole("radio", { name, exact: true })
      .check();
    await expect(page.locator(".app").first()).toHaveAttribute("data-width", name.toLowerCase());
    return pixelsOf(await column.evaluate((element) => getComputedStyle(element).maxWidth)) ?? 0;
  };
  await reader.getByRole("button", { name: "Look settings" }).click();
  const narrow = await widthAt("Narrow");
  expect(await widthAt("Wide")).toBeGreaterThan(narrow);
  await panel.getByRole("button", { name: "Reset look" }).click();
  await page.keyboard.press("Escape");
}

async function drawnFaces(session: CDPSession, selector: string): Promise<Array<string>> {
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });

  return fonts.filter((face) => face.isCustomFont).map((face) => face.familyName);
}

async function checkEveryStyle(page: Page): Promise<void> {
  const root = page.locator(".app").first();
  const group = page.getByRole("radiogroup", { name: "Style", exact: true });
  await sequence(STYLE.options, async ({ id, label }) => {
    const face = DISPLAY_FACES[id];
    const tile = group.locator(`.st-tile[data-style="${id}"]`);
    await expect(tile.locator(".st-letter")).toHaveCSS(
      "font-family",
      new RegExp(`^"?${face}`, "u"),
    );
    await group.getByRole("radio", { name: label, exact: true }).check();
    await expect(root).toHaveAttribute("data-style", id);
    await expect(page.locator("html")).toHaveAttribute("data-style", id);
    await expect(root).toHaveCSS("--f-display", new RegExp(`^"${face}"`, "u"));
  });
}

async function keepsStyleBesideAnOlderTab(page: Page): Promise<void> {
  const older = await page.context().newPage();
  try {
    await older.goto("/icon.svg");
    const cached = await older.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
    const kept = LookRecord.parse(JSON.parse(cached ?? "{}"));
    await older.evaluate(
      ([key, look]) => {
        localStorage.setItem(key, look);
      },
      [
        STORAGE_KEY,
        JSON.stringify({ ...kept, style: "library", font: "library", size: "small" }),
      ] as const,
    );
    const root = page.locator(".app").first();
    await expect(root).toHaveAttribute("data-size", "small");
    await expect(root).toHaveAttribute("data-style", "desk");
  } finally {
    await older.close();
  }
}

export async function styleChoices(page: Page, browser: Browser): Promise<void> {
  const errors: Array<Error> = [];
  page.on("pageerror", (error) => errors.push(error));
  expect((await page.request.patch("/api/settings/look", { data: knownLook(DEFAULTS) })).ok()).toBe(
    true,
  );
  await page.goto("/");
  const root = page.locator(".app").first();
  await checkFirstPaint(page, browser);
  await checkExtensionPages(browser);
  await checkLegacyLook(page);
  await checkRefusedStyle(page);
  await checkFullStorage(page);
  await pickLayout(page, "Grid", "grid");
  const opener = page.getByRole("button", { name: "Look settings", exact: true }).first();
  const panel = page.getByRole("dialog", { name: "Look settings", exact: true });
  const choose = (group: string, name: string) =>
    panel
      .getByRole("radiogroup", { name: group })
      .getByRole("radio", { name, exact: true })
      .check();
  await opener.click();
  await choose("Style", "Marker");
  await page.keyboard.press("Escape");
  await page.locator(".mh-nav").getByRole("link").last().focus();
  await page.keyboard.press("Tab");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("radio", { name: "Marker" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(root).toHaveAttribute("data-style", "desk");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await checkEveryStyle(page);
  const title = page.locator(".it-title").first();
  const sizeOf = () => title.evaluate((element) => getComputedStyle(element).fontSize);
  const medium = await sizeOf();
  await sequence(
    [
      ["Theme", "Sepia", "data-theme", "sepia"],
      ["Text size", "Large", "data-size", "large"],
      ["Text width", "Narrow", "data-width", "narrow"],
      ["Card images", "Off", "data-images", "off"],
    ] as const,
    async ([label, name, attribute, value]) => {
      await choose(label, name);
      await expect(root).toHaveAttribute(attribute, value);
    },
  );
  await expect(title).not.toHaveCSS("font-size", medium);
  await withSlowNetwork(page, async (network) => {
    await network.send("DOM.enable");
    await network.send("CSS.enable");
    await choose("Style", "Desk");
    await expect
      .poll(() => drawnFaces(network, ".masthead .wordmark"))
      .toContain(DISPLAY_FACES.desk);
  });
  await keepsStyleBesideAnOlderTab(page);
  await choose("Text size", "Large");
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  await context.addCookies(await page.context().cookies());
  const second = await context.newPage();
  const other = second.locator(".app").first();
  await second.goto("/");
  await checkOtherBrowserLook(other);
  await second.getByRole("button", { name: "Look settings", exact: true }).first().click();
  await second
    .getByRole("radiogroup", { name: "Text size", exact: true })
    .getByRole("radio", { name: "Small" })
    .check();
  await page.reload();
  await expect(root).toHaveAttribute("data-style", "desk");
  await opener.click();
  await panel.getByRole("button", { name: "Reset look" }).click();
  const expectReset = async () => {
    await sequence(
      LOOK_ROWS.filter((setting) => setting.look),
      async ({ attribute, key }) => {
        await expect(root).toHaveAttribute(attribute, DEFAULTS[key]);
      },
    );
    await expect(root).toHaveAttribute("data-theme", "sepia");
    await expect(root).toHaveAttribute("data-layout", "grid");
  };
  await expectReset();
  await page.reload();
  await expectReset();
  await second.reload();
  await expect(other).toHaveAttribute("data-style", DEFAULTS.style);
  await expect(other).toHaveAttribute("data-theme", "sepia");
  await expect(other).toHaveAttribute("data-size", "small");
  await context.close();
  await opener.click();
  await choose("Theme", "Light");
  await page.keyboard.press("Escape");
  await pickLayout(page, "List", "list");
  expect(errors).toEqual([]);
}
