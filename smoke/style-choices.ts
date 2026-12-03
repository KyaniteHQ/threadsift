import { expect, type Page } from "@playwright/test";

export async function styleChoices(page: Page): Promise<void> {
  await page.goto("/topics");
  await page.evaluate(() => {
    localStorage.setItem(
      "threadsift.settings",
      JSON.stringify({ style: "monocle", font: "news", accent: "rust" }),
    );
  });
  await page.reload();
  const root = page.locator(".app").first();
  await expect(root).toHaveAttribute("data-style", "library");
  await expect(root).toHaveAttribute("data-font", "library");
  await expect(root).toHaveCSS("--ah", "42");
  const panel = page.getByRole("dialog", { name: "Look settings" });
  await page.getByRole("button", { name: "Look settings" }).first().click();
  const style = panel.getByRole("combobox", { name: "Style", exact: true });
  const font = panel.getByRole("combobox", { name: "Font" });
  await panel.getByRole("radio", { name: "Cobalt" }).check();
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
    await style.selectOption(material);
    await expectMaterial();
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
  await page.keyboard.press("Escape");
}
