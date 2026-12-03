import { type Browser, type Page, expect } from "@playwright/test";

import { ADD_LABEL, NOTICES, PASTE_LABEL } from "../web/src/text.ts";
import { PHONE } from "./screen-checks.ts";

const SLOW_4G = {
  offline: false,
  latency: 562.5,
  downloadThroughput: 180_000,
  uploadThroughput: 84_375,
};

const LIMIT = 0.001;

interface LayoutShift extends PerformanceEntry {
  readonly value: number;
  readonly hadRecentInput: boolean;
  readonly sources: readonly { readonly node: Node | null }[];
}

async function shiftsOn(page: Page, screen: string): Promise<string[]> {
  await expect(page.getByRole("heading").first()).toBeVisible();
  await page.waitForLoadState("networkidle");

  return page.evaluate(
    async ({ name, limit }) => {
      await document.fonts.ready;

      const observer = new PerformanceObserver(() => {});

      observer.observe({ type: "layout-shift", buffered: true });

      const entries = observer.takeRecords();

      observer.disconnect();

      return entries
        .filter((entry): entry is LayoutShift => "hadRecentInput" in entry)
        .filter((entry) => !entry.hadRecentInput && entry.value > limit)
        .map((entry) => {
          const node = entry.sources[0]?.node;
          const moved = node instanceof Element ? node : node?.parentElement;

          return `${name}: ${entry.value.toFixed(4)} ${moved?.className ?? ""}`;
        });
    },
    { name: screen, limit: LIMIT },
  );
}

async function refusedPaste(page: Page): Promise<void> {
  const card = page.locator(".paste-card").filter({ hasText: NOTICES.invalid });

  await page.getByRole("textbox", { name: PASTE_LABEL }).fill("not a link");
  await page.getByRole("button", { name: ADD_LABEL }).click();
  await expect(card).toBeVisible();
}

async function hrefOf(page: Page, link: string): Promise<string> {
  return (await page.locator(link).first().getAttribute("href")) ?? "";
}

async function shiftsAt(page: Page, screen: string, address: string): Promise<string[]> {
  await page.goto(address);

  return shiftsOn(page, screen);
}

export async function noLayoutShift(page: Page, browser: Browser): Promise<void> {
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
    viewport: PHONE,
  });

  try {
    const phone = await context.newPage();
    const network = await context.newCDPSession(phone);

    await network.send("Network.enable");
    await network.send("Network.setCacheDisabled", { cacheDisabled: true });
    await network.send("Network.emulateNetworkConditions", SLOW_4G);
    await phone.goto("/");

    const item = await hrefOf(phone, "article.it a");

    await refusedPaste(phone);

    const library = await shiftsOn(phone, "library and a refused Paste");
    const index = await shiftsAt(phone, "Index", "/topics");
    const topic = await shiftsAt(phone, "Topic page", await hrefOf(phone, ".ix-it a"));
    const settings = await shiftsAt(phone, "Settings", "/settings");
    const reader = await shiftsAt(phone, "Reader", item);

    expect([...library, ...index, ...topic, ...settings, ...reader]).toEqual([]);
  } finally {
    await context.close();
  }
}
