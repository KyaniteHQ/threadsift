import type { Locator, Page } from "@playwright/test";

const SIGNS = ".formula :is(munder, mover) > mo[stretchy]:nth-child(2):not([class])";
const END_WIDTH = 8;
const LEAST_WIDTH = 32;

const ENDS = ["left", "right"] as const;

type End = (typeof ENDS)[number];

const widthOf = (sign: Locator): Promise<number> =>
  sign.evaluate((mo) => mo.previousElementSibling?.getBoundingClientRect().width ?? 0);

async function picture(page: Page, sign: Locator, end: End): Promise<string> {
  const clip = await sign.evaluate(
    async (mo, { side, width }) => {
      const place = () => {
        const { left, right } = (mo.previousElementSibling ?? mo).getBoundingClientRect();

        return side === "left" ? left : right - width;
      };

      mo.scrollIntoView({ block: "center", inline: "nearest" });
      mo.closest(".sx")?.scrollBy(place() - innerWidth / 2, 0);
      await new Promise((painted) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(painted);
        });
      });

      const { y, height } = mo.getBoundingClientRect();

      return { x: place(), y, width, height };
    },
    { side: end, width: END_WIDTH },
  );

  return (await page.screenshot({ clip, scale: "css" })).toString("base64");
}

async function isCut(page: Page, sign: Locator, end: End): Promise<boolean> {
  const shown = await picture(page, sign, end);

  await sign.evaluate((mo) => {
    mo.style.visibility = "hidden";
  });

  const hidden = await picture(page, sign, end);

  await sign.evaluate((mo) => {
    mo.style.visibility = "";
  });

  return shown === hidden;
}

export async function cutSigns(page: Page): Promise<ReadonlyArray<string>> {
  const signs = page.locator(SIGNS);
  const problems: Array<string> = [];

  try {
    await signs.first().waitFor({ state: "attached" });
  } catch {
    return ["draws no stretched sign of a formula"];
  }

  for (const sign of await signs.all()) {
    if ((await widthOf(sign)) < LEAST_WIDTH) continue;

    for (const end of ENDS) {
      if (await isCut(page, sign, end)) {
        problems.push(`cuts the ${end} end of a ${(await sign.textContent()) ?? ""} in a formula`);
      }
    }
  }

  return problems;
}
