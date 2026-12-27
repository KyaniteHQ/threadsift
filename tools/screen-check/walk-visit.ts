import type { Page, Request, Route } from "@playwright/test";

import { sequence } from "../sample-instance/sequence.ts";
import type { ScreenCheck } from "./page/main.ts";
import type { Control } from "./page/moves.ts";

declare global {
  interface Window {
    screenCheck: ScreenCheck;
  }
}

export type Look = Readonly<Record<string, string>>;

export interface Finding {
  readonly rule: string;
  readonly at: string;
  readonly what: string;
}

export interface Looks {
  readonly storageKey: string;
  readonly first: Look;
  readonly styles: ReadonlyArray<Look>;
  readonly themes: ReadonlyArray<string>;
}

export interface Visit {
  readonly page: Page;
  readonly at: string;
  readonly path: string;
  readonly isPhone: boolean;
  readonly size: { readonly width: number; readonly height: number };
  readonly looks: Looks;
  readonly network: Network;
}

export const FLOORS = { target: 44, text: 12, nearEdge: 5 } as const;

const MAIN = "/__screen-check/page/main.ts";
const TALLEST = 6000;
const FONT_SHIFT = 0.05;
const REFUSED_MS = 60;
const STEP_MS = 1500;
const LOAD_MS = 15_000;

const byRule = (rule: string, all: ReadonlyArray<string>) => all.map((what) => ({ rule, what }));

export class Network {
  refusal: 429 | 500 = 500;
  readonly #isSignedIn: boolean;
  readonly #failedReads = new Set<string>();
  readonly #open = new Set<Request>();
  #answers: Array<() => void> | null = [];
  #faces: Array<() => void> | null = [];

  constructor(isSignedIn: boolean) {
    this.#isSignedIn = isSignedIn;
  }

  get failedReads(): Array<string> {
    return [...this.#failedReads];
  }

  async watch(page: Page): Promise<void> {
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());

      if (
        this.#isSignedIn &&
        !response.ok() &&
        response.request().method() === "GET" &&
        pathname.startsWith("/api/")
      ) {
        this.#failedReads.add(`${pathname} answered ${String(response.status())}`);
      }
    });
    page.on("request", (request) => {
      if (request.url().includes("/api/")) this.#open.add(request);
    });
    page.on("requestfinished", (request) => this.#open.delete(request));
    page.on("requestfailed", (request) => this.#open.delete(request));
    await page.route(/\/api\/|\.woff2/u, (route) => this.#answer(route));
  }

  async #answer(route: Route): Promise<void> {
    const { pathname } = new URL(route.request().url());
    const isToken = pathname === "/api/tokens";

    if (route.request().method() !== "GET" && !isToken) {
      await new Promise((done) => {
        setTimeout(done, REFUSED_MS);
      });
      await route.fulfill({
        status: this.refusal,
        headers: { "retry-after": "840" },
        json: { error: "refused by the walk", retryAfter: 840 },
      });

      return;
    }

    const line = pathname.endsWith(".woff2") ? this.#faces : this.#answers;

    if (line !== null && pathname !== "/api/session") {
      await new Promise<void>((go) => {
        line.push(go);
      });
    }

    await route.continue();
  }

  get isQuiet(): boolean {
    return this.#open.size === (this.#answers?.length ?? 0);
  }

  forgetLastPage(): void {
    this.#open.clear();
  }

  letOneAnswerThrough(): boolean {
    const go = this.#answers?.shift();

    go?.();

    return go !== undefined;
  }

  letAnswersThrough(): void {
    const held = this.#answers ?? [];

    this.#answers = null;
    for (const go of held) go();
  }

  letFacesThrough(): void {
    const held = this.#faces ?? [];

    this.#faces = null;
    for (const go of held) go();
  }
}

export async function settle({ network, page }: Visit): Promise<void> {
  const end = Date.now() + LOAD_MS;
  const step = async (): Promise<void> => {
    await page.evaluate((limit) => window.screenCheck.calm(2, limit), STEP_MS);

    if (network.isQuiet) return;
    if (Date.now() > end) throw new Error("An answer of the Instance is still missing.");

    await step();
  };

  await step();
  await page.evaluate((limit) => window.screenCheck.calm(2, limit), STEP_MS);
}

async function answersOneByOne(visit: Visit, quiet = 0): Promise<void> {
  const { network, page } = visit;
  const went = network.letOneAnswerThrough();

  await page.evaluate((limit) => window.screenCheck.calm(3, limit), STEP_MS);

  const nowQuiet = went || !network.isQuiet ? 0 : quiet + 1;

  if (nowQuiet < 2) await answersOneByOne(visit, nowQuiet);
}

async function open(visit: Visit): Promise<void> {
  await visit.page.goto("about:blank");
  visit.network.forgetLastPage();
  await visit.page.goto(visit.path, { waitUntil: "commit" });
  await visit.page.locator(".app").first().waitFor({ state: "attached" });
  await visit.page.evaluate((from) => import(from), MAIN);
}

export async function openPlainly(visit: Visit): Promise<void> {
  visit.network.letAnswersThrough();
  visit.network.letFacesThrough();
  await visit.page.setViewportSize(visit.size);
  await open(visit);
  await settle(visit);
  await visit.page.evaluate(() => window.screenCheck.still());
}

async function loadFaults(visit: Visit): Promise<Array<Finding>> {
  const { at, network, page } = visit;

  await open(visit);
  await answersOneByOne(visit);
  network.letAnswersThrough();

  const onData = await page.evaluate(() => window.screenCheck.takeShifts());

  network.letFacesThrough();
  await page.evaluate(() => window.screenCheck.still());

  const onFaces = await page.evaluate(() => window.screenCheck.takeShifts());
  const score = onFaces.reduce((sum, { value }) => sum + value, 0);

  return [
    ...network.failedReads.map((what) => ({ rule: "failed-read", at, what })),
    ...onData.map(({ what }) => ({ rule: "shift", at, what })),
    ...(score > FONT_SHIFT
      ? [{ rule: "font-shift", at, what: `${score.toFixed(3)}: ${onFaces[0]?.what ?? ""}` }]
      : []),
  ];
}

async function grow({ page, size }: Visit): Promise<void> {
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
  const height = Math.min(TALLEST, size.height + hidden);

  await page.setViewportSize({ width: size.width, height });
  await page.evaluate(
    ([visible, full]) => {
      const app = document.querySelector<HTMLElement>(".app");

      app?.style.setProperty("--vh", `${String(visible)}px`);
      app?.style.setProperty("height", `${String(full)}px`);
    },
    [size.height, height],
  );
}

const show = ({ looks, page }: Visit, shown: Look) =>
  page.evaluate(([key, next]) => window.screenCheck.showLook(key, next), [
    looks.storageKey,
    shown,
  ] as const);

async function shapeFaults({ isPhone, page }: Visit) {
  const { cutText, sideways, smallTargets, smallText } = await page.evaluate(
    (floors) => window.screenCheck.measure(floors),
    FLOORS,
  );

  return [
    byRule("sideways", sideways),
    byRule("cut-text", cutText),
    byRule("small-text", smallText),
    isPhone ? byRule("small-target", smallTargets) : [],
    await page.evaluate(
      (phone) => [...window.screenCheck.boxFaults(), ...window.screenCheck.controlFaults(phone)],
      isPhone,
    ),
    isPhone ? await page.evaluate(() => window.screenCheck.ringFaults()) : [],
  ].flat();
}

async function forcedFaults({ page }: Visit) {
  await page.evaluate(() => {
    window.screenCheck.rememberStates();
  });
  await page.emulateMedia({ forcedColors: "active" });

  const lost = await page.evaluate(async () => {
    await window.screenCheck.still();

    return window.screenCheck.lostStates();
  });

  await page.emulateMedia({ forcedColors: "none" });

  return lost;
}

async function styleFaults(visit: Visit, style: Look): Promise<Array<Finding>> {
  const { at, looks, page } = visit;
  const found: Array<Finding> = [];
  const add = (part: string, faults: ReadonlyArray<{ rule: string; what: string }>) => {
    found.push(...faults.map(({ rule, what }) => ({ rule, what, at: `${at}-${part}` })));
  };
  const name = Object.values(style).join("+");

  await sequence(looks.themes, async (theme) => {
    await show(visit, { ...looks.first, ...style, theme });

    if (theme === looks.themes[0]) {
      add(name, await shapeFaults(visit));
      add(`${name}-forced`, await forcedFaults(visit));
    }

    add(`${name}-${theme}`, await page.evaluate(() => window.screenCheck.inkFaults()));
  });

  return found;
}

export interface Seen {
  readonly findings: ReadonlyArray<Finding>;
  readonly controls: {
    readonly press: ReadonlyArray<Control>;
    readonly type: ReadonlyArray<Control>;
  };
}

export async function inspectScreen(visit: Visit): Promise<Seen> {
  const { at, isPhone, looks, page } = visit;
  const findings = await loadFaults(visit);
  const controls = await page.evaluate(() => ({
    press: window.screenCheck.controls("press"),
    type: window.screenCheck.controls("type"),
  }));
  const asSeen = await page.evaluate(
    (phone) => [...window.screenCheck.boxFaults(), ...window.screenCheck.controlFaults(phone)],
    isPhone,
  );

  findings.push(...asSeen.map(({ rule, what }) => ({ rule, at, what })));
  await grow(visit);
  await sequence([...looks.styles], async (style) => {
    findings.push(...(await styleFaults(visit, style)));
  });

  return { findings, controls };
}
