import { expect, type Browser, type CDPSession, type Locator, type Page } from "@playwright/test";

import { SETTINGS } from "../design/system/settings-table.ts";
import { DEFAULTS, STORAGE_KEY } from "../design/system/settings.ts";
import { sharedLook } from "../src/core/contract/look-contract.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { SLOW_4G } from "./layout-shift-flow.ts";
import { pickLayout } from "./screen-checks.ts";

const pickReading = (panel: Locator, group: string, value: string) =>
  panel
    .getByRole("radiogroup", { name: group })
    .getByRole("radio", { name: value, exact: true })
    .check();

async function expectReadingText(text: Locator, hyphens: string, align: string): Promise<void> {
  await expect(text).toHaveCSS("hyphens", hyphens);
  await expect(text).toHaveCSS("text-align", align);
}

export async function checkPostReadingOptions(page: Page): Promise<void> {
  const panel = page.getByRole("dialog", { name: "Look settings" });
  const reader = page.locator(".reader");
  const post = reader.locator(".rd-orig .md p").first();
  const comment = reader.locator(".rd-comments .md p").first();
  await reader.getByRole("button", { name: "Look settings" }).click();
  await sequence(["Narrow", "Wide"], async (width) => {
    await pickReading(panel, "Text width", width);
    await pickReading(panel, "Justification", "Off");
    await pickReading(panel, "Hyphenation", "On");
    await expectReadingText(post, "auto", "start");
    await expectReadingText(comment, "manual", "start");
    await pickReading(panel, "Hyphenation", "Off");
    await pickReading(panel, "Justification", "On");
    await expectReadingText(post, "manual", "justify");
    await expectReadingText(comment, "manual", "start");
  });
  await panel.getByRole("button", { name: "Reset look" }).click();
  await page.keyboard.press("Escape");
}

async function drawnFaces(session: CDPSession, selector: string): Promise<string[]> {
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });

  return fonts.filter((face) => face.isCustomFont).map((face) => face.familyName);
}

export async function styleChoices(page: Page, browser: Browser): Promise<void> {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  expect(
    (
      await page.request.patch("/api/settings/look", {
        data: { ...sharedLook(DEFAULTS), accent: "rust" },
      })
    ).ok(),
  ).toBe(true);
  await page.goto("/");
  const root = page.locator(".app").first();
  await expect(root).toHaveAttribute("data-hyphenation", "off");
  await expect(root).toHaveAttribute("data-justify", "off");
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
      await page.reload();
      await expect(root).toHaveAttribute("data-style", "library");
      await expect(root).toHaveAttribute("data-font", "library");
      await expect(root).toHaveCSS("--ah", "42");
      await expect(root).toHaveAttribute("data-density", "compact");
      await expect(root).not.toHaveAttribute("data-tags");
      await expect(root).not.toHaveAttribute("data-comments");
      await expect(root).not.toHaveAttribute("data-open-as");
      if (legacy.openAs === "page") {
        await page.locator("article.it .it-open").first().click();
        await expect(page.locator("dialog.sheet:modal .rd-title")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page).toHaveURL(/\/$/u);
      }
    },
  );
  await pickLayout(page, "Grid", "grid");
  const opener = page.getByRole("button", { name: "Look settings" }).first();
  const panel = page.getByRole("dialog", { name: "Look settings" });
  await page.locator(".mh-nav").getByRole("link").last().focus();
  await page.keyboard.press("Tab");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("radio", { name: "Library" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(root).toHaveAttribute("data-style", "broadsheet");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  const style = panel.getByRole("radiogroup", { name: "Style", exact: true });
  const sample = panel.locator(".st-sample");
  const paragraph = sample.locator("p");
  const row = sample.locator(".st-sample-row");
  const strip = sample.locator(".it-share");
  const beforeSize = await paragraph.evaluate((p) => getComputedStyle(p).fontSize);
  const beforePadding = await row.evaluate((r) => getComputedStyle(r).paddingBlockStart);
  await expect(row.locator(".ic")).toBeVisible();
  await sequence(
    [
      ["library", /Schibsted Grotesk/u, /Schibsted Grotesk/u],
      ["broadsheet", /Source Serif 4/u, /Schibsted Grotesk/u],
      ["workbench", /Schibsted Grotesk/u, /Commit Mono/u],
    ] as const,
    async ([id, reading, display]) => {
      const tile = style.locator(`.st-tile[data-style="${id}"]`);
      await expect(tile).toHaveCSS("font-family", reading);
      await expect(tile.locator(".st-letter")).toHaveCSS("font-family", display);
    },
  );
  await sequence(
    [
      ["Theme", "Sepia", "data-theme", "sepia"],
      ["Text size", "Large", "data-size", "large"],
      ["Text width", "Narrow", "data-width", "narrow"],
      ["Hyphenation", "On", "data-hyphenation", "on"],
      ["Density", "Comfortable", "data-density", "comfortable"],
      ["Card images", "Off", "data-images", "off"],
    ] as const,
    async ([label, name, attribute, value]) => {
      await panel
        .getByRole("radiogroup", { name: label })
        .getByRole("radio", { name, exact: true })
        .check();
      await expect(root).toHaveAttribute(attribute, value);
    },
  );
  await expectReadingText(paragraph, "auto", "start");
  await pickReading(panel, "Hyphenation", "Off");
  await pickReading(panel, "Justification", "On");
  await expect(root).toHaveAttribute("data-justify", "on");
  await expectReadingText(paragraph, "manual", "justify");
  await pickReading(panel, "Hyphenation", "On");
  await expect(paragraph).not.toHaveCSS("font-size", beforeSize);
  await expect(row).not.toHaveCSS("padding-block-start", beforePadding);
  await expect(row.locator(".ic")).toBeHidden();
  await expect(strip).toBeVisible();
  const font = panel.getByRole("combobox", { name: "Font" });
  await style.getByRole("radio", { name: "Library" }).check();
  const check = async (
    material: string,
    override: string,
    readingFace: string,
    textFace: string,
  ) => {
    const expectMaterial = async () => {
      await expect(root).toHaveAttribute("data-style", material);
      await expect(root).toHaveCSS("--hw", material === "broadsheet" ? "2px" : "1px");
      await expect(root).toHaveCSS("--r2", material === "broadsheet" ? "0px" : "2px");
      await expect(root).toHaveCSS("--nc", material === "workbench" ? "0" : /^0?\.005$/u);
    };
    await style.locator(`input[value="${material}"]`).check();
    await expectMaterial();
    await expect(font).toHaveValue(material);
    await expect(root).toHaveCSS(
      "--f-display",
      material === "workbench" ? /Commit Mono/u : /Schibsted Grotesk/u,
    );
    await expect(root).toHaveCSS("--f-read", new RegExp(readingFace, "u"));
    await expect(root).toHaveCSS("--ah", "145");
    await font.selectOption(override);
    await expect(root).toHaveAttribute("data-font", override);
    await expect(paragraph).toHaveCSS("font-family", new RegExp(textFace, "u"));
    const moss = await strip.evaluate((bar) => getComputedStyle(bar).backgroundImage);
    await panel.getByRole("radio", { name: "Cobalt" }).check();
    await expect(strip).not.toHaveCSS("background-image", moss);
    await expect(root).toHaveCSS("--f-read", new RegExp(textFace, "u"));
    await expect(root).toHaveCSS("--ah", "258");
    await expect(root).toHaveAttribute("data-accent", "cobalt");
    await expectMaterial();
  };
  await expect(font.getByRole("option")).toHaveCount(4);
  const network = await page.context().newCDPSession(page);
  try {
    await network.send("DOM.enable");
    await network.send("CSS.enable");
    await network.send("Network.enable");
    await network.send("Network.setCacheDisabled", { cacheDisabled: true });
    await network.send("Network.emulateNetworkConditions", SLOW_4G);
    await check("workbench", "atkinson", "Schibsted Grotesk", "Atkinson Hyperlegible Next");
    await expect
      .poll(() => drawnFaces(network, ".st-sample p"))
      .toContain("Atkinson Hyperlegible Next");
    await expect
      .poll(() => drawnFaces(network, ".it-strip .it-src span"))
      .toContain("Atkinson Hyperlegible Mono ExtraLight");
  } finally {
    await network.detach();
  }
  await check("broadsheet", "library", "Source Serif 4", "Schibsted Grotesk");
  await check("workbench", "broadsheet", "Schibsted Grotesk", "Source Serif 4");
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  await context.addCookies(await page.context().cookies());
  const second = await context.newPage();
  const other = second.locator(".app").first();
  await second.goto("/");
  await second.reload();
  await expect(other).toHaveAttribute("data-style", "workbench");
  await expect(other).toHaveAttribute("data-hyphenation", "on");
  await expect(other).toHaveAttribute("data-justify", "on");
  await expect(other).toHaveAttribute("data-accent", "cobalt");
  await expect(other).toHaveAttribute("data-theme", "sepia");
  await expect(other).toHaveAttribute("data-layout", "list");
  await expect(other).toHaveAttribute("data-size", "medium");
  await second.getByRole("button", { name: "Look settings" }).first().click();
  await second
    .getByRole("radiogroup", { name: "Text size" })
    .getByRole("radio", { name: "Small" })
    .check();
  await page.reload();
  await expect(root).toHaveAttribute("data-style", "workbench");
  await expect(root).toHaveAttribute("data-font", "broadsheet");
  await expect(root).toHaveCSS("--ah", "258");
  await page.getByRole("button", { name: "Look settings" }).first().click();
  await panel.getByRole("button", { name: "Reset look" }).click();
  await expectReadingText(paragraph, "manual", "start");
  const expectReset = async () => {
    await sequence(
      SETTINGS.filter((setting) => setting.look),
      async ({ attribute, key }) => {
        await expect(root).toHaveAttribute(attribute, DEFAULTS[key]);
      },
    );
    await expect(root).toHaveAttribute("data-theme", "sepia");
    await expect(root).toHaveAttribute("data-layout", "grid");
    await expect(root).toHaveCSS("--ah", "145");
  };
  await expectReset();
  await page.reload();
  await expectReset();
  await second.reload();
  await expect(other).toHaveAttribute("data-style", "library");
  await expect(other).toHaveAttribute("data-hyphenation", "off");
  await expect(other).toHaveAttribute("data-justify", "off");
  await expect(other).toHaveAttribute("data-accent", "moss");
  await expect(other).toHaveAttribute("data-theme", "sepia");
  await expect(other).toHaveAttribute("data-size", "small");
  await context.close();
  await opener.click();
  await panel.getByRole("radio", { name: "Light", exact: true }).check();
  await page.keyboard.press("Escape");
  await pickLayout(page, "List", "list");
  expect(errors).toEqual([]);
}
