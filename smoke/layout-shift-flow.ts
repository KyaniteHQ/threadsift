import { expect } from "@playwright/test";
import type { Browser, BrowserContext, CDPSession, Locator, Page } from "@playwright/test";

import { EMPTY_LIST, NOTICES } from "../web/src/text.ts";
import { watchContext } from "./document-checks.ts";
import { afterTwoFrames } from "./reader-side-items.ts";
import { pasteLink } from "./saved-page-flow.ts";
import { PHONE } from "./screen-checks.ts";

const SLOW_4G = {
  offline: false,
  latency: 562.5,
  downloadThroughput: 180_000,
  uploadThroughput: 84_375,
};

export async function withSlowNetwork(page: Page, run: (session: CDPSession) => Promise<void>) {
  const network = await page.context().newCDPSession(page);
  try {
    await network.send("Network.enable");
    await network.send("Network.setCacheDisabled", { cacheDisabled: true });
    await network.send("Network.emulateNetworkConditions", SLOW_4G);
    await run(network);
  } finally {
    await network.detach();
  }
}

const LIMIT = 0.001;

interface LayoutShift extends PerformanceEntry {
  readonly value: number;
  readonly hadRecentInput: boolean;
  readonly sources: ReadonlyArray<{ readonly node: Node | null }>;
}

type ShiftsOn = (page: Page, screen: string, arrived: Locator) => Promise<Array<string>>;

async function watchShifts(context: BrowserContext): Promise<ShiftsOn> {
  const shifts: Array<string> = [];

  await context.addInitScript(
    (report: (value: number, moved: string) => void) => {
      new PerformanceObserver((list) => {
        const entries = list
          .getEntries()
          .filter(
            (entry): entry is LayoutShift =>
              "value" in entry && "hadRecentInput" in entry && "sources" in entry,
          );

        for (const entry of entries) {
          const node = entry.sources[0]?.node;
          const moved = node instanceof Element ? node : node?.parentElement;

          if (!entry.hadRecentInput) report(entry.value, moved?.className ?? "");
        }
      }).observe({ type: "layout-shift", buffered: true });
    },
    (value: number, moved: string) => {
      if (value > LIMIT) shifts.push(`${value.toFixed(4)} ${moved}`);
    },
    { exposeFunctions: true },
  );

  return async (page, screen, arrived) => {
    await expect(arrived.first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await afterTwoFrames(page);

    return shifts.splice(0).map((shift) => `${screen}: ${shift}`);
  };
}

async function refusedPaste(page: Page): Promise<Locator> {
  await pasteLink(page, "not a link");

  return page.locator(".paste-card").filter({ hasText: NOTICES.invalid });
}

async function addressOf(link: Locator, expected: RegExp): Promise<string> {
  await expect(link).toHaveAttribute("href", expected);

  const address = await link.getAttribute("href");

  if (address === null) throw new Error("The link lost its address");

  return address;
}

async function onSlowPhone(
  page: Page,
  browser: Browser,
  run: (phone: Page, shiftsOn: ShiftsOn) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: await page.context().cookies(), origins: [] },
    viewport: PHONE,
  });

  try {
    const expectNoViolations = await watchContext(context);
    const shiftsOn = await watchShifts(context);
    const phone = await context.newPage();
    await withSlowNetwork(phone, async () => {
      await phone.goto("/");
      await run(phone, shiftsOn);
      await expectNoViolations(phone);
    });
  } finally {
    await context.close();
  }
}

export async function emptyLibraryShifts(page: Page, browser: Browser): Promise<void> {
  await onSlowPhone(page, browser, async (phone, shiftsOn) => {
    const firstRun = phone.getByRole("heading", { name: EMPTY_LIST.heading, exact: true });

    expect(await shiftsOn(phone, "empty library", firstRun)).toEqual([]);
  });
}

export async function populatedLibraryShifts(page: Page, browser: Browser): Promise<void> {
  await onSlowPhone(page, browser, async (phone, shiftsOn) => {
    const items = await shiftsOn(phone, "library", phone.locator("article.it"));
    const item = await addressOf(phone.locator("article.it a.it-open").first(), /^\/items\/\d+$/u);
    const paste = await shiftsOn(phone, "refused Paste", await refusedPaste(phone));

    await phone.goto("/topics");

    const index = await shiftsOn(phone, "Index", phone.locator('main[aria-busy="false"] .ix-row'));

    const topicAddress = await addressOf(phone.locator(".ix-row a").first(), /^\/topics\/./u);

    let held = false;

    await phone.route(
      "**/api/topics/**",
      async (route) => {
        await expect(phone.locator('main[aria-busy="true"] .ti-row').first()).toBeVisible();
        await afterTwoFrames(phone);
        held = true;
        await route.continue();
      },
      { times: 1 },
    );
    await phone.goto(topicAddress);

    const topic = await shiftsOn(
      phone,
      "Topic page",
      phone.locator('main[aria-busy="false"] .ti-row'),
    );

    expect(held).toBe(true);

    await phone.goto("/settings/ai");

    const settings = await shiftsOn(
      phone,
      "Settings",
      phone.locator('main[aria-busy="false"] #ai h2'),
    );

    await phone.goto(item);

    const reader = await shiftsOn(phone, "Reader", phone.locator(".rd-nt"));

    expect([...items, ...paste, ...index, ...topic, ...settings, ...reader]).toEqual([]);
  });
}
