import { expect, type Page } from "@playwright/test";

export async function styleChoices(page: Page): Promise<void> {
  await page.goto("/topics");
  const panel = page.getByRole("dialog", { name: "Look settings" });
  await page.getByRole("button", { name: "Look settings" }).first().click();
  const style = panel.getByRole("combobox", { name: "Style", exact: true });
  const font = panel.getByRole("combobox", { name: "Font" });
  const root = page.locator(".app").first();
  await panel.getByRole("radio", { name: "Cobalt" }).check();
  const check = async (
    material: string,
    override: string,
    readingFace: string,
    textFace: string,
  ) => {
    await style.selectOption(material);
    await expect(font).toHaveValue(material);
    await expect(root).toHaveCSS(
      "--f-display",
      material === "workbench" ? /Commit Mono/u : /Schibsted Grotesk/u,
    );
    await expect(root).toHaveCSS("--f-read", new RegExp(readingFace, "u"));
    await expect(root).toHaveCSS("--ah", "145");
    await font.selectOption(override);
    await panel.getByRole("radio", { name: "Cobalt" }).check();
    await expect(root).toHaveCSS("--f-read", new RegExp(textFace, "u"));
    await expect(root).toHaveCSS("--ah", "258");
  };
  await check("broadsheet", "library", "Source Serif 4", "Schibsted Grotesk");
  await check("workbench", "broadsheet", "Schibsted Grotesk", "Source Serif 4");
  await check("library", "broadsheet", "Schibsted Grotesk", "Source Serif 4");
  await panel.getByRole("button", { name: "Reset look" }).click();
  await page.keyboard.press("Escape");
}
