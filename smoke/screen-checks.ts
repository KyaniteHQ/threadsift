import { type Locator, type Page, expect } from "@playwright/test";

import { LAYOUT } from "../design/system/settings-table.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { INSTANCE_LABEL, MENU_LABEL } from "../web/src/text.ts";

const PHONE = { width: 390, height: 844 };

export const [LIST, GRID] = [LAYOUT.options[0].label, LAYOUT.options[1].label];

const TARGET_PX = 44;

export async function expectTarget(target: Locator): Promise<void> {
  const box = await target.boundingBox();

  expect(box?.width).toBeGreaterThanOrEqual(TARGET_PX);
  expect(box?.height).toBeGreaterThanOrEqual(TARGET_PX);
}

const BANDS = ["phone", "narrow", "medium", "wide"] as const;

async function appHasMeasured(page: Page): Promise<void> {
  await page.waitForFunction((bands) => {
    const app = document.querySelector<HTMLElement>(".app");

    if (app === null) return true;

    const style = getComputedStyle(document.documentElement);
    const under = bands.filter(
      (band) => app.clientWidth < Number(style.getPropertyValue(`--bp-${band}`).replace("px", "")),
    );

    return app.dataset["bp"] === [...under, "full"].join(" ");
  }, BANDS);
}

export async function atViewport(
  page: Page,
  size: Readonly<{ width: number; height: number }>,
  steps: () => Promise<void>,
): Promise<void> {
  const entry = page.viewportSize();

  if (entry === null) throw new Error("the smoke runs with a fixed viewport");

  await page.setViewportSize(size);
  await appHasMeasured(page);

  try {
    await steps();
  } finally {
    await page.setViewportSize(entry);
    await appHasMeasured(page);
  }
}

export const atPhoneWidth = (page: Page, steps: () => Promise<void>): Promise<void> =>
  atViewport(page, PHONE, steps);

const masthead = (page: Page) => page.getByRole("banner");

export async function openOwnerMenu(page: Page): Promise<void> {
  await masthead(page).getByRole("button", { name: INSTANCE_LABEL, exact: true }).click();
}

export async function openPhoneMenu(page: Page): Promise<void> {
  await masthead(page).getByRole("button", { name: MENU_LABEL, exact: true }).click();
}

export async function openFromMasthead(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await masthead(page).getByRole("link", { name, exact: true }).click();
}

export async function openInstanceSettings(page: Page): Promise<void> {
  await page.goto("/");
  await openOwnerMenu(page);
  await page.getByRole("link", { name: SETTINGS.instanceSettings, exact: true }).click();
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      column: (document.querySelector("main")?.scrollWidth ?? 0) - window.innerWidth,
    };
  });

  expect(overflow.page).toBeLessThanOrEqual(0);
  expect(overflow.column).toBeLessThanOrEqual(0);
}

export const expectFitsPhone = (page: Page): Promise<void> =>
  atPhoneWidth(page, () => expectNoSidewaysScroll(page));

export async function expectScrollEnded(scroller: Locator): Promise<void> {
  await expect
    .poll(() =>
      scroller.evaluate(async (element) => {
        const before = element.scrollTop;

        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        });

        return element.scrollTop - before;
      }),
    )
    .toBe(0);
}

export const layoutGroup = (page: Page) =>
  page.getByRole("radiogroup", { name: LAYOUT.label, exact: true });

export async function pickLayout(page: Page, name: string, id: string): Promise<void> {
  await layoutGroup(page).getByRole("radio", { name, exact: true }).check();
  await expect(page.locator(".app")).toHaveAttribute("data-layout", id);
}
