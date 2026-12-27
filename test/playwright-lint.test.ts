import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { playwrightLocatorRule } from "../tools/oxlint/threadsift/rules/playwright-locator.ts";
import { playwrightMeasureRule } from "../tools/oxlint/threadsift/rules/playwright-measure.ts";
import { playwrightStepOrderRule } from "../tools/oxlint/threadsift/rules/playwright-step-order.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

const inSmoke = join(REPOSITORY_ROOT, "smoke/any-flow.ts");

tester.run("playwright-locator", playwrightLocatorRule, {
  valid: [
    {
      code: 'await page.getByRole("button", { name: "Save", exact: true }).click();',
      filename: inSmoke,
    },
    { code: 'await page.getByRole("button", { name: /^Save/u }).click();', filename: inSmoke },
    {
      code: 'await expect(page.getByText("Saved", { exact: true }).filter({ visible: true })).toBeVisible();',
      filename: inSmoke,
    },
    { code: 'await expect(page.locator(".topic-head:visible")).toBeVisible();', filename: inSmoke },
    {
      code: 'const head = page.locator(".topic-head").filter({ visible: true }); await expect(head).toBeVisible();',
      filename: inSmoke,
    },
    { code: 'await expect(page.locator(".toast")).toHaveCount(0);', filename: inSmoke },
    { code: 'await row.getByRole("button", { name: "Save" }).click();', filename: inSmoke },
  ],
  invalid: [
    {
      code: 'await page.getByRole("link", { name: "Topics" }).click();',
      filename: inSmoke,
      errors: [{ messageId: "substring" }],
    },
    {
      code: 'const tab = await context.newPage(); await tab.getByLabel("Search").fill("x");',
      filename: inSmoke,
      errors: [{ messageId: "substring" }],
    },
    {
      code: 'await expect(dialog.getByText("The Export is ready")).toBeVisible();',
      filename: inSmoke,
      errors: [{ messageId: "announced" }],
    },
    {
      code: 'const head = page.locator(".topic-head"); await expect(head).toHaveText("Reading");',
      filename: inSmoke,
      errors: [{ messageId: "hiddenCopy" }],
    },
    {
      code: 'async function shown({ page }) { await page.locator(".log-row").click(); }',
      filename: inSmoke,
      errors: [{ messageId: "hiddenCopy" }],
    },
  ],
});

tester.run("playwright-measure", playwrightMeasureRule, {
  valid: [
    {
      code: 'import { expect } from "@playwright/test";\nasync function shown(page) { return page.evaluate(async () => { const images = [...document.images]; for (const image of images) await image.decode(); return images.map(({ currentSrc }) => currentSrc); }); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function tall(page) { const ready = page.evaluate(() => document.fonts.ready); await ready; return page.evaluate(() => document.body.offsetHeight); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function top(page) { await page.evaluate(() => document.fonts.ready); return page.locator("h1").boundingBox(); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function wide(page) { await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBe(390); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nconst measured = () => list.scrollTop;\nasync function flow(page) { await page.evaluate(() => document.fonts.ready); return measured(); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function shown(page) { return page.evaluate(async (image) => { await image.decode(); return image.naturalWidth; }); }',
      filename: inSmoke,
    },
    { code: "const at = list.getBoundingClientRect();", filename: inSmoke },
  ],
  invalid: [
    {
      code: 'import { expect } from "@playwright/test";\nasync function tall(page, steps) { for (const step of steps) { await page.evaluate(() => document.fonts.ready); } return page.evaluate(() => document.body.offsetHeight); }',
      filename: inSmoke,
      errors: [{ messageId: "fonts" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function tall(page) { const ready = page.evaluate(() => document.fonts.ready); const height = await page.evaluate(() => document.body.offsetHeight); await ready; return height; }',
      filename: inSmoke,
      errors: [{ messageId: "fonts" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function tall(page) { const later = async () => { await page.evaluate(() => document.fonts.ready); }; register(later); return page.evaluate(() => document.body.offsetHeight); }',
      filename: inSmoke,
      errors: [{ messageId: "fonts" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function tall(page, wait) { if (wait) await page.evaluate(() => document.fonts.ready); return page.evaluate(() => document.body.offsetHeight); }',
      filename: inSmoke,
      errors: [{ messageId: "fonts" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function shown(page) { return page.evaluate((image) => { void image.decode(); return image.naturalWidth; }); }',
      filename: inSmoke,
      errors: [{ messageId: "image" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function top(page) { return page.evaluate(() => document.body.offsetHeight); }',
      filename: inSmoke,
      errors: [{ messageId: "fonts" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nconst measured = () => list.scrollTop;\nasync function flow(page) { return measured(); }',
      filename: inSmoke,
      errors: [{ messageId: "fonts" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function shown(page) { return page.locator("img").evaluate(({ naturalHeight }) => naturalHeight); }',
      filename: inSmoke,
      errors: [{ messageId: "image" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function level(page) {\n  await page.evaluate(() => document.fonts.ready);\n  const label = await page.locator("label").boundingBox();\n  const field = await page.locator("input").boundingBox();\n  return [label, field];\n}',
      filename: inSmoke,
      errors: [{ messageId: "split" }],
    },
  ],
});

tester.run("playwright-step-order", playwrightStepOrderRule, {
  valid: [
    {
      code: "held.resolve(); await delivered.promise; await expect(row).toHaveCount(0);",
      filename: inSmoke,
    },
    { code: "held.resolve(); await expect(row).toBeVisible();", filename: inSmoke },
    {
      code: "async function flow() { await expect(loading).toBeVisible(); held.resolve(); await expect(loading).toBeHidden(); }",
      filename: inSmoke,
    },
    {
      code: 'await page.keyboard.press("Escape"); await expect(dialog).toBeHidden();',
      filename: inSmoke,
    },
    {
      code: 'await page.goto("/"); await expect(page.locator("main")).toBeVisible(); await page.clock.pauseAt(at);',
      filename: inSmoke,
    },
    { code: "answer.resolve(); await delivered.promise;", filename: inSmoke },
    {
      code: 'await page.route("**/api", async (route) => { asked.resolve(); await route.continue(); });',
      filename: inSmoke,
    },
    { code: 'await request.post("/api/sweep", { data: {} });', filename: inSmoke },
    {
      code: "async function onPhone(page, run) { await page.setViewportSize(PHONE); try { await run(); } finally { await page.setViewportSize(DESKTOP); } }",
      filename: inSmoke,
    },
  ],
  invalid: [
    {
      code: "held.resolve(); await expect(row).toHaveCount(0);",
      filename: inSmoke,
      errors: [{ messageId: "released" }],
    },
    {
      code: "held.resolve(); await expect(row).not.toBeVisible();",
      filename: inSmoke,
      errors: [{ messageId: "released" }],
    },
    {
      code: "held.resolve(); expect(await titles(page)).toEqual(before);",
      filename: inSmoke,
      errors: [{ messageId: "released" }],
    },
    {
      code: 'await field.press("Escape"); await page.getByRole("link").click();',
      filename: inSmoke,
      errors: [{ messageId: "escape" }],
    },
    {
      code: "await page.reload(); await page.clock.pauseAt(at);",
      filename: inSmoke,
      errors: [{ messageId: "pause" }],
    },
    {
      code: "held.resolve(); await unchanged(page);",
      filename: inSmoke,
      errors: [{ messageId: "released" }],
    },
    {
      code: 'await page.request.put("/api/look");',
      filename: inSmoke,
      errors: [{ messageId: "body" }],
    },
    {
      code: "async function wideFlow(page) { await page.setViewportSize(WIDE); await steps(page); }",
      filename: inSmoke,
      errors: [{ messageId: "viewport" }],
    },
  ],
});
