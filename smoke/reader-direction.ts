import { expect } from "@playwright/test";
import type { Locator } from "@playwright/test";

async function expectTextStart(block: Locator, direction: "ltr" | "rtl"): Promise<void> {
  await expect(block).toHaveCSS("direction", direction);
  const gap = await block.evaluate((element, side) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const line = range.getClientRects()[0];
    if (line === undefined) throw new Error("The block has no rendered text");
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const inset =
      Number(style.paddingInlineStart.replace("px", "")) +
      Number(style.borderInlineStartWidth.replace("px", ""));
    return (side === "rtl" ? box.right - line.right : line.left - box.left) - inset;
  }, direction);
  expect(Math.abs(gap)).toBeLessThan(1);
}

export async function expectReaderTextStart(
  reader: Locator,
  direction: "ltr" | "rtl",
): Promise<void> {
  await expect(reader.locator(".rd-orig .md > p").first()).toBeVisible();
  await Promise.all(
    [
      ".rd-title",
      ".rd-summary",
      ".rd-points li",
      ".rd-orig .md > p:first-child",
      ".cm-fold .md p",
    ].map((selector) => expectTextStart(reader.locator(selector).first(), direction)),
  );
}

function taskGap(item: Locator, direction: "ltr" | "rtl"): Promise<number> {
  return item.evaluate((element, side) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const marker = texts.nextNode();
    if (!(marker instanceof Text) || !marker.data.startsWith("[x]")) {
      throw new Error("Missing checked marker");
    }
    const range = document.createRange();
    range.setStart(marker, 0);
    range.setEnd(marker, 3);
    const box = range.getBoundingClientRect();
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      if (!(node instanceof Text)) continue;
      const start = node.data.search(/\S/u);
      if (start < 0) continue;
      range.setStart(node, start);
      range.setEnd(node, start + 1);
      const letter = range.getBoundingClientRect();
      return side === "rtl" ? box.left - letter.right : letter.left - box.right;
    }
    throw new Error("Missing task text");
  }, direction);
}

export async function expectGardenBlocks(reader: Locator): Promise<void> {
  const post = reader.locator(".rd-orig .md");
  await expectTextStart(
    post.getByText("The first leaves appeared on Friday.", { exact: true }),
    "ltr",
  );
  await Promise.all(
    [
      "موسم الريحان",
      "وضعت الوعاء قرب النافذة.",
      "تحتاج البذور إلى ضوء خفيف.",
      "ضوء الصباح.",
      "أوراق جديدة.",
      "سجل البذور.",
    ].map(async (text) => {
      await expectTextStart(post.getByText(text, { exact: true }).filter({ visible: true }), "rtl");
    }),
  );
  await Promise.all(
    ["سقيت البذور.", "أفحص التراب.", "وضعت الأصيص.", "أراقب الأوراق."].map(async (text) => {
      const item = post.getByRole("listitem").filter({ hasText: text });
      const paragraph = item.locator("p");
      await expectTextStart((await paragraph.count()) === 0 ? item : paragraph, "rtl");
      await expect(item).toHaveCSS("margin-left", "0px");
      expect(
        await item.evaluate((el) => Number(getComputedStyle(el).marginRight.replace("px", ""))),
      ).toBeGreaterThan(0);
    }),
  );
  await Promise.all(
    ["غصن صغير.", "الصنف", "عدد الأوراق."].map(async (text) => {
      const item = post.getByRole("listitem").filter({ hasText: text }).first();
      await expect(item).toHaveCSS("margin-left", "0px");
      expect(
        await item.evaluate((el) => Number(getComputedStyle(el).marginRight.replace("px", ""))),
      ).toBeGreaterThan(0);
    }),
  );
  await post.evaluate(async (element) => {
    await element.ownerDocument.fonts.ready;
  });
  const tasks = post.getByRole("listitem");
  const [rtlGap, ltrGap] = await Promise.all([
    taskGap(tasks.filter({ hasText: "سقيت البذور." }), "rtl"),
    taskGap(tasks.filter({ hasText: "Water the seedlings." }), "ltr"),
  ]);
  expect(ltrGap).toBeGreaterThan(0);
  expect(rtlGap).toBeCloseTo(ltrGap, 1);
  const quotes = post.locator("blockquote");
  await expect(quotes).toHaveCount(6);
  await Promise.all(
    (await quotes.all()).map(async (quote) => {
      await expect(quote).toHaveCSS("border-left-width", "0px");
      expect(
        await quote.evaluate((el) =>
          Number(getComputedStyle(el).borderRightWidth.replace("px", "")),
        ),
      ).toBeGreaterThan(0);
    }),
  );
  const quote = quotes.filter({ hasText: "تحتاج البذور إلى ضوء خفيف." });
  const byline = quote.locator(".x-byline");
  await expect(byline).toHaveCSS("direction", "ltr");
  const links = byline.locator(".x-permalink");
  const permalink = links.getByRole("link", { name: "View on X" });
  await expect(permalink).toHaveCSS("direction", "ltr");
  const left = await quote.evaluate(
    (el) =>
      el.getBoundingClientRect().left + Number(getComputedStyle(el).paddingLeft.replace("px", "")),
  );
  const identity = await byline.locator(".x-identity").boundingBox();
  const date = await links.locator("time").boundingBox();
  const view = await permalink.boundingBox();
  expect(identity?.x).toBeCloseTo(left, 0);
  expect(date?.x).toBeCloseTo(left, 0);
  expect(view?.x).toBeGreaterThan((date?.x ?? 0) + (date?.width ?? 0));
  const bullet = await reader
    .locator(".rd-points li")
    .first()
    .evaluate((el) => getComputedStyle(el, "::before").right);
  expect(Number(bullet.replace("px", ""))).toBeLessThan(0);
  await expectTextStart(post.locator("blockquote .code pre"), "ltr");
  const table = post.locator("blockquote").getByRole("table");
  const first = await table.getByRole("columnheader").first().boundingBox();
  const last = await table.getByRole("columnheader").last().boundingBox();
  expect(first?.x).toBeLessThan(last?.x ?? 0);
  await expectTextStart(table.getByRole("cell", { name: "ريحان" }), "rtl");
  const positions = await post.getByText("C++", { exact: true }).evaluate((el) => {
    const text = el.firstChild;
    if (!text) throw new Error("Missing inline code");
    return [0, 1, 2].map((i) => {
      const r = document.createRange();
      r.setStart(text, i);
      r.setEnd(text, i + 1);
      return r.getBoundingClientRect().left;
    });
  });
  expect(positions).toEqual(positions.toSorted((a, b) => a - b));
}
