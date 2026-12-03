import { expect, type Page } from "@playwright/test";

import { sequence } from "../tools/readme-images/sequence.ts";
import { pickLayout } from "./screen-checks.ts";

export async function styleChoices(page: Page): Promise<void> {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto("/");
  const root = page.locator(".app").first();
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
        (stored) => {
          localStorage.setItem("threadsift.settings", JSON.stringify(stored));
        },
        { ...legacy, style: "monocle", accent: "rust", density: "roomy" },
      );
      await page.reload();
      await expect(root).toHaveAttribute("data-style", "library");
      await expect(root).toHaveAttribute("data-font", "library");
      await expect(root).toHaveCSS("--ah", "42");
      await expect(root).toHaveAttribute("data-density", "compact");
      await expect(root).not.toHaveAttribute("data-tags");
      await expect(root).not.toHaveAttribute("data-comments");
      await expect(root).not.toHaveAttribute("data-open-as");
    },
  );
  await pickLayout(page, "Grid", "grid");
  const opener = page.getByRole("button", { name: "Look settings" }).first();
  const panel = page.getByRole("dialog", { name: "Look settings" });
  await opener.press("Enter");
  await expect(panel.getByRole("radio", { name: "Library" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(root).toHaveAttribute("data-style", "broadsheet");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  const style = panel.getByRole("radiogroup", { name: "Style", exact: true });
  await sequence(
    [
      ["Theme", "Sepia", "data-theme", "sepia"],
      ["Text size", "Large", "data-size", "large"],
      ["Text width", "Narrow", "data-width", "narrow"],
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
    await panel.getByRole("radio", { name: "Cobalt" }).check();
    await expect(root).toHaveCSS("--f-read", new RegExp(textFace, "u"));
    await expect(root).toHaveCSS("--ah", "258");
    await expect(root).toHaveAttribute("data-accent", "cobalt");
    await expectMaterial();
  };
  await check("broadsheet", "library", "Source Serif 4", "Schibsted Grotesk");
  await check("workbench", "broadsheet", "Schibsted Grotesk", "Source Serif 4");
  await check("library", "broadsheet", "Schibsted Grotesk", "Source Serif 4");
  await page.reload();
  await expect(root).toHaveAttribute("data-style", "library");
  await expect(root).toHaveAttribute("data-font", "broadsheet");
  await expect(root).toHaveCSS("--ah", "258");
  await page.getByRole("button", { name: "Look settings" }).first().click();
  await panel.getByRole("button", { name: "Reset look" }).click();
  await expect(root).toHaveAttribute("data-theme", "sepia");
  await expect(root).toHaveAttribute("data-layout", "grid");
  await panel.getByRole("radio", { name: "Light", exact: true }).check();
  await page.keyboard.press("Escape");
  await pickLayout(page, "List", "list");
  expect(errors).toEqual([]);
}
