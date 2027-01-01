import type { Locator, Page } from "@playwright/test";

const SIGNS =
  ".formula:not([data-wide]) :is(munder, mover) > mo[stretchy]:nth-child(2):not([class])";
const END_WIDTH = 8;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function endsOf(sign: Locator): Promise<ReadonlyArray<Box>> {
  await sign.scrollIntoViewIfNeeded();

  return sign.evaluate((mo, width) => {
    const { left, right } = (mo.previousElementSibling ?? mo).getBoundingClientRect();
    const { y, height } = mo.getBoundingClientRect();

    return right - left < width * 4
      ? []
      : [left, right - width].map((x) => ({ x, y, width, height }));
  }, END_WIDTH);
}

const pictures = (page: Page, ends: ReadonlyArray<Box>): Promise<ReadonlyArray<string>> =>
  Promise.all(
    ends.map(async (clip) => (await page.screenshot({ clip, scale: "css" })).toString("base64")),
  );

export async function cutSigns(page: Page): Promise<ReadonlyArray<string>> {
  const cut: Array<string> = [];

  for (const sign of await page.locator(SIGNS).all()) {
    const ends = await endsOf(sign);
    const shown = await pictures(page, ends);

    await sign.evaluate((mo) => {
      mo.style.visibility = "hidden";
    });
    const hidden = await pictures(page, ends);

    await sign.evaluate((mo) => {
      mo.style.visibility = "";
    });

    if (shown.some((picture, at) => picture === hidden[at])) {
      cut.push((await sign.textContent()) ?? "");
    }
  }

  return cut;
}
