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
    { code: 'await page.locator("html").evaluate((root) => root.lang);', filename: inSmoke },
    { code: 'await page.locator("#app").click();', filename: inSmoke },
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
    {
      code: 'await page.locator(".reader").locator(".head").click();',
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
    {
      code: 'import { expect } from "@playwright/test";\nasync function gap(page) { await page.evaluate(() => document.fonts.ready); return page.evaluate(() => { const [one, two] = document.querySelectorAll("p"); return two.offsetTop - one.offsetTop; }); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function wide(page) { await page.evaluate(() => document.fonts.ready); const width = await page.evaluate(() => document.body.scrollWidth); expect(width).toBe(390); const height = await page.evaluate(() => document.body.scrollHeight); expect(height).toBe(800); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function moved(page) { await page.evaluate(() => document.fonts.ready); await page.keyboard.press("End"); await expect(last).toBeInViewport(); const top = await list.evaluate((each) => each.scrollTop); expect(top).toBe(9); }',
      filename: inSmoke,
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function scrolled(page) { await page.evaluate(() => { document.body.scrollTop = 120; }); }',
      filename: inSmoke,
    },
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
    {
      code: 'import { expect } from "@playwright/test";\nconst topOf = async (target) => (await target.boundingBox()).y;\nasync function level(page) { await page.evaluate(() => document.fonts.ready); expect(await topOf(label)).toBe(await topOf(field)); }',
      filename: inSmoke,
      errors: [{ messageId: "split" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function level(page) { await page.evaluate(() => document.fonts.ready); const [one, two] = await Promise.all([label.boundingBox(), field.boundingBox()]); expect(one.y).toBe(two.y); }',
      filename: inSmoke,
      errors: [{ messageId: "split" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function moved(page) { await page.evaluate(() => document.fonts.ready); await page.keyboard.press("End"); const top = await list.evaluate((each) => each.scrollTop); expect(top).toBe(9); }',
      filename: inSmoke,
      errors: [{ messageId: "moving" }],
    },
    {
      code: 'import { expect } from "@playwright/test";\nasync function opened(page) { await page.evaluate(() => document.fonts.ready); await link.click(); const box = await row.boundingBox(); expect(box.y).toBe(9); }',
      filename: inSmoke,
      errors: [{ messageId: "moving" }],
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
    {
      code: 'const answered = page.waitForResponse("**/api"); held.resolve(); await answered; await expect(row).toHaveCount(0);',
      filename: inSmoke,
    },
    {
      code: "await route.fulfill({ status: 500 }); await expect(row).toHaveCount(0);",
      filename: inSmoke,
    },
    {
      code: 'await page.goto("/"); await expect(main).toBeVisible(); const at = Date.now(); await page.clock.runFor(at); await page.clock.runFor(10);',
      filename: inSmoke,
    },
    {
      code: 'await request.fetch("/api/look"); await request.fetch("/api/look", { method: "POST", data: {} }); await request.delete("/api/look", { headers: { origin } });',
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
    {
      code: "let go; const gate = new Promise((resolve) => { go = resolve; }); async function flow() { go(); await expect(row).toHaveCount(0); }",
      filename: inSmoke,
      errors: [{ messageId: "released" }],
    },
    {
      code: "const { promise, resolve: open } = Promise.withResolvers(); async function flow() { open(); await page.evaluate(frame); }",
      filename: inSmoke,
      errors: [{ messageId: "released" }],
    },
    {
      code: "void held[0]?.fulfill({ status: 409 }); await expect(row).toBeVisible();",
      filename: inSmoke,
      errors: [{ messageId: "dropped" }],
    },
    {
      code: 'await page.goto("/"); const at = Date.now(); await page.clock.pauseAt(at);',
      filename: inSmoke,
      errors: [{ messageId: "pause" }],
    },
    {
      code: 'async function home(page) { await page.goto("/"); }\nasync function flow(page) { await home(page); await expect(page).toHaveURL("/"); await page.clock.fastForward(5000); }',
      filename: inSmoke,
      errors: [{ messageId: "pause" }],
    },
    {
      code: 'await request.post("/api/look", { headers: { accept: "text/plain" } });',
      filename: inSmoke,
      errors: [{ messageId: "body" }],
    },
    {
      code: 'async function gone(api: APIRequestContext) { await api.fetch("/api/look", { method: "DELETE" }); }',
      filename: inSmoke,
      errors: [{ messageId: "body" }],
    },
  ],
});

const list = (code: string) => ({
  code,
  filename: inSmoke,
  errors: [{ messageId: "firstOfList" }],
});
const kept = (code: string) => ({ code, filename: inSmoke });

tester.run("playwright-locator on a selector list", playwrightLocatorRule, {
  valid: [
    'await page.locator("main:visible, .reader:visible").first().waitFor();',
    'await page.locator("main, form").filter({ visible: true }).first().click();',
    'await page.locator(".items article.it").first().click();',
    "await page.locator('[data-title=\"a, b\"]').first().click();",
    'await page.locator("main, form").first().waitFor({ state: "attached" });',
    'await expect(page.locator(".pg-ghost, .it-ghost").first()).toBeHidden();',
    'await expect(page.locator(".pg-ghost, .it-ghost")).toHaveCount(0);',
    'await page.locator("main button:visible, form > button:visible").first().click();',
    'await page.locator(":is(main:visible, form:visible)").first().waitFor();',
    'await page.getByRole("button", { name: "Save", exact: true }).or(page.getByRole("link", { name: "Keep", exact: true })).first().click();',
  ].map((code) => kept(code)),
  invalid: [
    'await page.locator("main, form").first().waitFor();',
    'const SHELL = ".pg, .lib"; await page.locator(SHELL).first().click();',
    'const main = page.locator("main, dialog"); await main.first().waitFor();',
    'await page.locator([".rel", ".rd-comments"].join(", ")).first().click();',
    'const READY = { shell: "main, .empty" }; await page.locator(READY.shell).nth(0).waitFor();',
    "await page.locator(`#${id} .row, .empty`).first().click();",
    'await page.locator(":is(main, form)").first().waitFor();',
    'await page.locator("main:visible, form").first().waitFor();',
    'await page.locator(".pg-head, .rd-bar").getByRole("button").first().click();',
    'await page.locator("main").or(page.locator("form")).first().waitFor();',
    'const shell = (at) => at.locator("main, form"); await shell(page).first().waitFor();',
    'await page.waitForSelector("article, .empty");',
    'await page.locator("main:visible button, form:visible button").first().click();',
    'await page.locator("div:has(button:visible), form:visible").first().click();',
    'await page.locator("main:visible >> button, form:visible").first().click();',
  ].map((code) => list(code)),
});
