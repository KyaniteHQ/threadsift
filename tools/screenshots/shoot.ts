import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { z } from "zod";

import { STYLE, THEME } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS } from "../../design/system/settings.ts";
import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import { REDDIT_BOX_ORIGIN } from "../../src/core/contract/official-box.ts";
import { bestEffort, withCleanup } from "../../src/core/kernel/failure-log.ts";
import { BOX, MORE_LABEL } from "../../web/src/base/text.ts";
import { WAITING_LINKS } from "../../web/src/library/waiting-text.ts";
import { HIGHLIGHT_BOX, NOTE_REFUSALS, PASTED_TEXT } from "../../web/src/reader/reader-text.ts";
import { byDeadline } from "../sample-instance/rig.ts";
import { selectText } from "../sample-instance/select-text.ts";
import { sequence } from "../sample-instance/sequence.ts";
import { dropFocus, withoutOpening } from "../sample-instance/signed-in-page.ts";
import { answer, press, refuse, steps } from "./acts.ts";
import type { Screen } from "./acts.ts";
import { readInfo } from "./info.ts";
import { hiddenHeight, measure } from "./measure.ts";
import type { Measured } from "./measure.ts";
import { OWNER_SCREENS } from "./owner-screens.ts";
import { signedInWith, signedOutOf } from "./session.ts";
import { sheetOf } from "./sheet.ts";

const WIDTHS = { phone: [390, 844], tablet: [820, 1100], desktop: [1440, 900] } as const;

type Width = keyof typeof WIDTHS;

const TALLEST = 12_000;
const FLOORS = { target: 44, text: 14, nearEdge: 5 } as const;
const AT_ONCE = 6;
const ONE_LINK = "https://example.com/notes/a-quiet-home-server";
const MANY_LINKS = `${ONE_LINK}\nhttps://example.com/notes/backups\nhttps://example.com/notes/batteries`;
const STEP_MS = 20_000;
const SCREEN_MS = 120_000;
const CONTEXT_NOT_CLOSED = { event: "screen-context-not-closed", fields: {} } as const;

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
    "usage: node tools/screenshots/shoot.ts --info <info file> --out <folder> [--only <regex>] [--styles marker,desk] [--widths phone,tablet,desktop] [--theme dark]\n",
  );
  process.exit(2);
}

const out = values.out;
const info = readInfo(values.info);
const { ids, empty } = info;
const item = (key: string) => `/items/${String(ids[key])}`;

const pressIfShown = (name: string) => async (page: Page) => {
  const button = page.getByRole("button", { name, exact: true });

  if (await button.isVisible()) await button.click();
};

const fill = (text: string) => async (page: Page) => {
  await page.getByRole("textbox", { name: BOX.label }).fill(text);
};

const REDDIT_STAND_IN = `<!doctype html><title>Stand-in</title><body style="margin:0;font:16px/1.5 sans-serif"><p style="margin:0;padding:2rem;border:1px solid">Stand-in for the pictures. Reddit draws the post here.</p><script>parent.postMessage(JSON.stringify({ type: "resize.embed", data: 120 }), "*")</script>`;

const nothingWaits = steps(
  answer("**/api/waiting-links", { links: [], services: [] }),
  answer("**/api/tidyings", { tidyings: [] }),
);

const LIST = "**/api/v1/items?**";
const DETAIL = "**/api/v1/items/*";
const HIGHLIGHTS = "**/api/highlights*";
const SomeItemSchema = z.looseObject({ id: z.number() });
const ListAnswerSchema = z.looseObject({ items: z.array(SomeItemSchema) });
const DetailAnswerSchema = z.looseObject({ item: SomeItemSchema });

const answerWith = (key: string, over: Readonly<Partial<ItemDetail>>) => async (page: Page) => {
  await page.route(LIST, async (route) => {
    const response = await route.fetch();
    const body = ListAnswerSchema.parse(await response.json());
    const items = body.items.map((stored) =>
      stored.id === ids[key] ? { ...stored, ...over } : stored,
    );

    await route.fulfill({ response, json: { ...body, items } });
  });
  await page.route(DETAIL, async (route) => {
    const response = await route.fetch();
    const body = DetailAnswerSchema.parse(await response.json());

    await route.fulfill({ response, json: { ...body, item: { ...body.item, ...over } } });
  });
};

const UNSORTED = {
  image: null,
  digest: null,
  digestTitle: null,
  digestTopic: null,
  digestTopicKey: null,
  digestTopicColor: null,
  tags: [],
} as const;

const REDDIT_POST = {
  ...UNSORTED,
  source: "reddit",
  kind: "reddit-post",
  normalizedUrl: "https://reddit.com/r/all/comments/abc123/",
  originalUrl: "https://www.reddit.com/r/homeserverlog/comments/abc123/",
  community: "homeserverlog",
  author: null,
  title: "What does your rack draw at idle?",
  shownTitle: "What does your rack draw at idle?",
  postText: null,
  linkOnly: true,
} as const;

const REPOSITORY = {
  source: "github",
  kind: "github-repo",
  normalizedUrl: "https://github.com/quiet-shelf/rack",
  originalUrl: "https://github.com/quiet-shelf/rack",
  image: null,
  repository: {
    description: "Measures what a rack draws at the wall.",
    stars: 1240,
    language: "Rust",
    license: "MIT",
    pushedAt: Date.now(),
    topics: ["homelab", "power"],
  },
} as const;

const redditPost = (over: Readonly<Partial<ItemDetail>>) => async (page: Page) => {
  await page.route(`${REDDIT_BOX_ORIGIN}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: REDDIT_STAND_IN }),
  );
  await answerWith("ups", { ...REDDIT_POST, ...over })(page);
};

const HIGHLIGHTED = item("stabilizers");

const openBox = async (page: Page) => {
  await page.locator("mark").first().click();
};

const selectWords = async (page: Page) => {
  await selectText(page, "Clip the stabilizer legs");
  await page.getByRole("button", { name: HIGHLIGHT_BOX.addNote }).waitFor();
};

const writeNote = async (page: Page) => {
  await openBox(page);
  await press(HIGHLIGHT_BOX.changeNote)(page);
};

const loseNote = async (page: Page) => {
  await refuse("**/highlights/*/note", 503)(page);
  await writeNote(page);
  await page.getByRole("textbox", { name: HIGHLIGHT_BOX.noteLabel }).fill("Both boards have it.");
  await press(HIGHLIGHT_BOX.saveNote)(page);
  await page.getByText(NOTE_REFUSALS.failed).waitFor();
};

const SCREENS: ReadonlyArray<Screen> = [
  { name: "library", path: "/", before: nothingWaits },
  { name: "library-notices", path: "/" },
  { name: "library-waiting-links", path: "/", open: press(WAITING_LINKS.show) },
  { name: "library-topic", path: "/?topic=home+servers" },
  { name: "library-search", path: "/?q=note+offline" },
  { name: "library-search-close", path: "/?q=mechanical+backup+drive" },
  { name: "library-search-nothing", path: "/?q=marmalade" },
  { name: "library-empty", path: "/", from: "empty" },
  { name: "library-failed", path: "/", before: refuse(LIST, 500) },
  { name: "library-loading", path: "/", before: refuse(LIST, null), held: true },
  { name: "menu", path: "/", open: press("Menu") },
  { name: "topics-menu", path: "/", open: pressIfShown(MORE_LABEL) },
  { name: "box-one", path: "/", open: fill(ONE_LINK) },
  { name: "box-many", path: "/", open: fill(MANY_LINKS) },
  { name: "look-panel", path: item("four-bay"), open: press("Look") },
  { name: "reader-thread", path: item("four-bay") },
  { name: "reader-article", path: item("ups") },
  { name: "reader-x", path: item("local-first") },
  { name: "reader-highlighted", path: HIGHLIGHTED },
  { name: "reader-more", path: item("four-bay"), open: press(MORE_LABEL) },
  { name: "reader-loading", path: item("ups"), before: refuse(DETAIL, null), held: true },
  { name: "reader-failed", path: item("ups"), before: refuse(DETAIL, 500) },
  {
    name: "reader-processing",
    path: item("ups"),
    before: answerWith("ups", { status: "processing", digest: null }),
  },
  {
    name: "reader-unsorted",
    path: item("ups"),
    before: answerWith("ups", {
      ...UNSORTED,
      digestOutcome: "failed",
      digestFailure: "key-refused",
      retry: "digest",
    }),
  },
  { name: "reader-repository", path: HIGHLIGHTED, before: answerWith("stabilizers", REPOSITORY) },
  {
    name: "reader-reddit",
    path: item("ups"),
    before: redditPost({}),
  },
  {
    name: "reader-reddit-paste",
    path: item("ups"),
    before: redditPost({}),
    open: press(PASTED_TEXT.paste),
  },
  {
    name: "reader-reddit-remove",
    path: item("ups"),
    before: redditPost({
      postText: "The rack drew 48 watts.\n\nNow it draws 22.",
      linkOnly: false,
    }),
    open: press(PASTED_TEXT.remove),
  },
  { name: "highlight-new", path: HIGHLIGHTED, open: selectWords },
  { name: "highlight-saved", path: HIGHLIGHTED, open: openBox },
  { name: "highlight-note", path: HIGHLIGHTED, open: writeNote },
  { name: "highlight-note-lost", path: HIGHLIGHTED, open: loseNote },
  { name: "highlights", path: "/highlights" },
  { name: "highlights-empty", path: "/highlights", from: "empty" },
  { name: "highlights-failed", path: "/highlights", before: refuse(HIGHLIGHTS, 500) },
  { name: "highlights-loading", path: "/highlights", before: refuse(HIGHLIGHTS, null), held: true },
  ...OWNER_SCREENS,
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

function stateOf({ from }: Screen, settings: Settings) {
  if (from === "signed-out") return signedOutOf(info, settings);

  return signedInWith(from === "empty" ? empty : info, settings);
}

async function loaded(page: Page): Promise<void> {
  await page.locator("main:visible").first().waitFor();
  await page.waitForFunction(
    () => document.querySelector('main[aria-busy="true"], [data-ghost]') === null,
  );
}
async function idle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await still(page);
}

async function still(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(resolve);
      });
    });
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

  const hidden = await page.evaluate(hiddenHeight);
  const height = Math.min(TALLEST, tall + hidden);

  await page.setViewportSize({ width: across, height });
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
  const context = await byDeadline(() =>
    browser.newContext({
      baseURL: (screen.from === "empty" ? empty : info).base,
      viewport: { width: across, height: tall },
      isMobile: width === "phone",
      hasTouch: width === "phone",
      reducedMotion: "reduce",
      storageState: stateOf(screen, settings),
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

    await withoutOpening(page);
    await screen.before?.(page);
    await page.goto(screen.path);
    if (screen.held === true) await page.locator("[data-ghost]").first().waitFor();
    else {
      await loaded(page);
      await idle(page);
    }
    if (screen.open === undefined) await page.evaluate(dropFocus);
    else await screen.open(page);
    await still(page);

    await page
      .locator(`html[data-style="${style}"][data-theme="${settings.theme}"]`)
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
