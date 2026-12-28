import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { STYLE, THEME } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS } from "../../design/system/settings.ts";
import { bestEffort, withCleanup } from "../../src/core/kernel/failure-log.ts";
import { readInfo } from "../layout-shift/info.ts";
import type { BrowserInstance } from "../layout-shift/info.ts";
import { button, loaded } from "../layout-shift/presses.ts";
import type { SessionState } from "../layout-shift/presses.ts";
import { signedInWith, signedOutOf } from "../layout-shift/session.ts";
import { byDeadline } from "../sample-instance/rig.ts";
import { sequence } from "../sample-instance/sequence.ts";
import { dropFocus } from "../sample-instance/signed-in-page.ts";
import { measure } from "./measure.ts";
import type { Measured } from "./measure.ts";
import { sheetOf } from "./sheet.ts";

const WIDTHS = { phone: [390, 844], tablet: [820, 1100], desktop: [1440, 900] } as const;

type Width = keyof typeof WIDTHS;

const TALLEST = 12_000;
const FLOORS = { target: 44, text: 12, nearEdge: 5 } as const;
const AT_ONCE = 6;
const STEP_MS = 20_000;
const SCREEN_MS = 120_000;
const CONTEXT_NOT_CLOSED = { event: "screen-context-not-closed", fields: {} } as const;

interface Screen {
  readonly name: string;
  readonly path: string;
  readonly from?: "empty" | "signed-out";
  readonly open?: (page: Page) => Promise<void>;
}

interface Found extends Measured {
  readonly at: string;
  readonly notDrawn: ReadonlyArray<string>;
}

const { values } = parseArgs({
  options: {
    info: { type: "string" },
    out: { type: "string" },
    only: { type: "string", default: "." },
    styles: { type: "string", default: STYLE.options.map(({ id }) => id).join(",") },
    widths: { type: "string", default: "phone,desktop" },
    theme: { type: "string", default: "light" },
  },
});

if (values.info === undefined || values.out === undefined) {
  process.stderr.write(
    "usage: node tools/screen-check/shoot.ts --info <info file> --out <folder> [--only <regex>] [--styles marker,desk] [--widths phone,tablet,desktop] [--theme dark]\n",
  );
  process.exit(2);
}

process.env["LAYOUT_SHIFT_INFO"] = values.info;

const out = values.out;
const info = readInfo();

if (!("ids" in info)) throw new Error("The screens need the seeded Instance of serve.ts.");

const { ids, empty } = info;
const signedIn: BrowserInstance = info;
const item = (key: string) => `/items/${String(ids[key])}`;

const lookPanel = async (page: Page) => {
  await button(page.locator(".rd-bar"), "Look settings").click();
};

const SCREENS: ReadonlyArray<Screen> = [
  { name: "library", path: "/" },
  { name: "library-empty", path: "/", from: "empty" },
  { name: "look-panel", path: item("four-bay"), open: lookPanel },
  { name: "reader-thread", path: item("four-bay") },
  { name: "reader-article", path: item("ups") },
  { name: "reader-x", path: item("local-first") },
  { name: "index", path: "/topics" },
  { name: "topic", path: "/topics/home%20servers" },
  { name: "highlights", path: "/highlights" },
  { name: "proposals", path: "/proposals" },
  { name: "log", path: "/log" },
  { name: "import", path: "/import" },
  { name: "bot-setup", path: "/bot-setup" },
  { name: "settings", path: "/settings" },
  { name: "settings-ai", path: "/settings/ai" },
  { name: "settings-backup", path: "/settings/backup" },
  { name: "sign-in", path: "/", from: "signed-out" },
  { name: "reset", path: "/reset", from: "signed-out" },
];

const isWidth = (name: string): name is Width => Object.hasOwn(WIDTHS, name);

const only = new RegExp(values.only, "u");
const styles = STYLE.options.filter(({ id }) => values.styles.split(",").includes(id));
const widths = values.widths.split(",").filter((name) => isWidth(name));
const theme = THEME.options.find(({ id }) => id === values.theme)?.id;
const screens = SCREENS.filter(({ name }) => only.test(name));

if (theme === undefined || styles.length === 0 || widths.length === 0 || screens.length === 0) {
  throw new Error("No screen matches --only, --styles, --widths and --theme.");
}

function stateOf({ from }: Screen, settings: Settings): SessionState {
  if (from === "signed-out") return signedOutOf(signedIn, settings);

  return signedInWith(from === "empty" && empty !== undefined ? empty : signedIn, settings);
}

async function still(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.timeline === document.timeline &&
            animation.effect?.getComputedTiming().endTime !== Infinity,
        )
        .map((animation) =>
          animation.finished.catch((error: unknown) => {
            if (!(error instanceof DOMException) || error.name !== "AbortError") throw error;
          }),
        ),
    );
  });
}

async function grow(page: Page, width: Width): Promise<number> {
  const [across, tall] = WIDTHS[width];

  const hidden = await page.evaluate(() =>
    Math.max(
      0,
      ...[...document.querySelectorAll("*")].map((element) =>
        ["auto", "scroll"].includes(getComputedStyle(element).overflowY) &&
        element.clientWidth > window.innerWidth / 2
          ? element.scrollHeight - element.clientHeight
          : 0,
      ),
    ),
  );
  const height = Math.min(TALLEST, tall + hidden);

  await page.setViewportSize({ width: across, height });
  await page.evaluate(
    ([visible, full]) => {
      const app = document.querySelector<HTMLElement>(".app");

      app?.style.setProperty("--vh", `${String(visible)}px`);
      app?.style.setProperty("height", `${String(full)}px`);
    },
    [tall, height],
  );
  await still(page);

  return Math.max(0, tall + hidden - TALLEST);
}

function both(asSeen: Measured, whole: Measured): Measured {
  const joined = (kind: keyof Measured) => [...new Set([...asSeen[kind], ...whole[kind]])];

  return {
    sideways: joined("sideways"),
    smallTargets: whole.smallTargets,
    smallText: joined("smallText"),
    cutText: joined("cutText"),
    nearEdges: joined("nearEdges"),
  };
}

async function shoot(
  browser: Browser,
  screen: Screen,
  style: Settings["style"],
  width: Width,
): Promise<Found> {
  const settings = { ...choose(DEFAULTS, "style", style), theme: theme ?? DEFAULTS.theme };
  const [across, tall] = WIDTHS[width];
  const { cookies, origins } = stateOf(screen, settings);
  const context = await byDeadline(() =>
    browser.newContext({
      baseURL: screen.from === "empty" && empty !== undefined ? empty.base : info.base,
      viewport: { width: across, height: tall },
      isMobile: width === "phone",
      hasTouch: width === "phone",
      reducedMotion: "reduce",
      storageState: {
        cookies: [...cookies],
        origins: origins.map(({ origin, localStorage }) => ({
          origin,
          localStorage: [...localStorage],
        })),
      },
      timezoneId: "UTC",
      locale: "en-US",
    }),
  );

  context.setDefaultTimeout(STEP_MS);

  const overdue = setTimeout(() => {
    void bestEffort(CONTEXT_NOT_CLOSED, () => context.close());
  }, SCREEN_MS);
  const drawn = async (): Promise<Found> => {
    const page = await context.newPage();

    await page.route(/\/api\/items\/\d+\/(?:read|reading-progress)$/u, (route) => route.abort());
    await page.goto(screen.path);
    await loaded(page);
    await still(page);
    await screen.open?.(page);
    await still(page);
    await page.evaluate(dropFocus);

    await page
      .locator(`.app[data-style="${style}"][data-theme="${settings.theme}"]`)
      .waitFor({ state: "attached" });

    const at = `${screen.name}-${width}-${style}`;

    await page.screenshot({ path: join(out, `${at}.png`) });

    const asSeen = await page.evaluate(measure, FLOORS);
    const left = screen.open === undefined ? await grow(page, width) : 0;

    await page.screenshot({ path: join(out, `${at}-full.png`) });

    return {
      at,
      ...both(asSeen, await page.evaluate(measure, FLOORS)),
      notDrawn: left > 0 ? [`the last ${String(left)}px of the page`] : [],
    };
  };

  return withCleanup(CONTEXT_NOT_CLOSED, drawn, () => {
    clearTimeout(overdue);

    return context.close();
  });
}

mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
const found: Array<Found> = [];

const shootAll = async (): Promise<void> => {
  await sequence(styles, async ({ id }) => {
    const waiting = screens.flatMap((screen) => widths.map((width) => ({ screen, width })));

    const work = async (): Promise<void> => {
      const next = waiting.shift();

      if (next === undefined) return;

      found.push(await shoot(browser, next.screen, id, next.width));
      await work();
    };

    await Promise.all(Array.from({ length: AT_ONCE }, work));
  });
  await sequence(
    screens.flatMap(({ name }) => widths.map((width) => `${name}-${width}`)),
    (name) =>
      sheetOf(
        browser,
        styles.map(({ id }) => ({ label: id, file: join(out, `${name}-${id}-full.png`) })),
        join(out, `sheet-${name}.png`),
        name.endsWith("-phone") ? styles.length : Math.min(2, styles.length),
      ),
  );
};

await withCleanup({ event: "browser-not-closed", fields: {} }, shootAll, () => browser.close());

writeFileSync(join(out, "found.json"), JSON.stringify(found, null, 2));

for (const { at, ...measured } of found) {
  for (const [kind, entries] of Object.entries(measured)) {
    if (entries.length > 0) {
      process.stdout.write(`${at} ${kind}: ${[...new Set(entries)].slice(0, 8).join(" | ")}\n`);
    }
  }
}
process.stdout.write(`${String(found.length)} screens in ${out}\n`);
