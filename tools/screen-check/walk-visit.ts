import type { Page, Request, Route } from "@playwright/test";
import type { z } from "zod";

import { OWNER_KEY_BYTES, OWNER_KEY_PREFIX } from "../../src/core/contract/access-contract.ts";
import { OwnerKeyResponseSchema } from "../../src/core/contract/access-wire.ts";
import type {
  ProposalPage,
  ProposalStateSchema,
} from "../../src/core/contract/proposal-contract.ts";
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

interface Held {
  readonly request: Request;
  readonly path: string;
  readonly go: () => void;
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

const PROPOSALS = "/api/proposals";
const STILL_OPEN = { state: "open" } as const satisfies z.infer<typeof ProposalStateSchema>;
const GIVES_KEY = /\/api\/owner-key(?:\/reset)?$/u;
const NEW_KEY = OwnerKeyResponseSchema.parse({
  ownerKey: OWNER_KEY_PREFIX.concat(
    "aB3_".repeat(OWNER_KEY_BYTES).slice(0, Math.ceil((OWNER_KEY_BYTES * 8) / 6)),
  ),
});
const GIVES_TOKEN = /\/(?:[a-z-]+-token|tokens)$/u;
const MAIN = "/__screen-check/page/main.ts";
const TALLEST = 6000;
const FONT_SHIFT = 0.05;
const STEP_MS = 1500;
const LOAD_MS = 15_000;

const byRule = (rule: string, all: ReadonlyArray<string>) => all.map((what) => ({ rule, what }));

export class Network {
  refusal: 429 | 500 = 500;
  givesKeys = false;
  #hasRefusedKey = false;
  #refusing = Promise.resolve();
  readonly #isSignedIn: boolean;
  readonly #failedReads = new Set<string>();
  readonly #open = new Set<Request>();
  readonly #waiting: Array<() => void> = [];
  #answers: Array<Held> | null = [];
  #faces: Array<Held> | null = [];

  readonly #proposals: ProposalPage | undefined;

  constructor(isSignedIn: boolean, proposals?: ProposalPage) {
    this.#isSignedIn = isSignedIn;
    this.#proposals = proposals;
  }

  get hasRefusedKey(): boolean {
    return this.#hasRefusedKey;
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
      if (!request.url().endsWith(".woff2")) this.#open.add(request);
    });
    const close = (request: Request) => {
      this.#open.delete(request);
      this.#tellIfQuiet();
    };

    page.on("requestfinished", close);
    page.on("requestfailed", close);
    await page.route(/\/api\/|\.woff2/u, (route) => this.#answer(route));
  }

  async #answer(route: Route): Promise<void> {
    const { pathname } = new URL(route.request().url());

    if (route.request().method() !== "GET" && !GIVES_TOKEN.test(pathname)) {
      await this.#refusing;

      if (GIVES_KEY.test(pathname)) {
        this.#hasRefusedKey = true;

        if (this.givesKeys) {
          await route.fulfill({ json: NEW_KEY });

          return;
        }
      }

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
        line.push({ request: route.request(), path: pathname, go });
        this.#tellIfQuiet();
      });
    }

    await (this.#proposals !== undefined && pathname.startsWith(PROPOSALS)
      ? route.fulfill({ json: pathname === PROPOSALS ? this.#proposals : STILL_OPEN })
      : route.continue());
  }

  #tellIfQuiet(): void {
    if (!this.isQuiet) return;

    for (const tell of this.#waiting.splice(0)) tell();
  }

  async quiet(): Promise<void> {
    if (this.isQuiet) return;

    const { promise, resolve } = Promise.withResolvers<boolean>();
    const timer = setTimeout(() => {
      resolve(false);
    }, LOAD_MS);

    this.#waiting.push(() => {
      resolve(true);
    });

    const isQuiet = await promise;

    clearTimeout(timer);

    if (!isQuiet) throw new Error("An answer of the Instance is still missing.");
  }

  get isQuiet(): boolean {
    const held = new Set((this.#answers ?? []).map(({ request }) => request));

    return [...this.#open].every((request) => held.has(request));
  }

  holdRefusals(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();

    this.#refusing = promise;

    return resolve;
  }

  forgetLastPage(): void {
    this.#open.clear();
    if (this.#answers !== null) this.#answers = [];
    if (this.#faces !== null) this.#faces = [];
  }

  holdAnswers(): void {
    this.#answers = [];
  }

  letOneAnswerThrough(order: ReadonlyArray<string>): string | null {
    const rank = ({ path }: Held) => (order.includes(path) ? order.indexOf(path) : order.length);
    const [next = null] = (this.#answers ?? []).toSorted(
      (one, other) => rank(one) - rank(other) || one.path.localeCompare(other.path),
    );

    if (next === null) return null;

    this.#answers = (this.#answers ?? []).filter((held) => held !== next);
    next.go();

    return next.path;
  }

  letAnswersThrough(): void {
    const held = this.#answers ?? [];

    this.#answers = null;
    for (const { go } of held) go();
  }

  letFacesThrough(): void {
    const held = this.#faces ?? [];

    this.#faces = null;
    for (const { go } of held) go();
  }
}

export async function settle(visit: Visit, end = Date.now() + LOAD_MS): Promise<void> {
  const { network, page } = visit;

  if (Date.now() > end) throw new Error("The page never stops asking the Instance.");

  await network.quiet();
  await page.evaluate((limit) => window.screenCheck.calm(3, limit), STEP_MS);

  if (!network.isQuiet) await settle(visit, end);
}

interface Went {
  readonly path: string;
  readonly showedPage: boolean;
}

async function answersOneByOne(
  visit: Visit,
  order: ReadonlyArray<string>,
  end = Date.now() + LOAD_MS,
): Promise<ReadonlyArray<Went>> {
  const showsPage = () => visit.page.evaluate(() => document.querySelector("main") !== null);

  await settle(visit);

  const showedPage = await showsPage();
  const path = visit.network.letOneAnswerThrough(order);

  if (path === null) {
    if (showedPage) return [];
    if (Date.now() > end) throw new Error("The page never showed its main part.");

    return answersOneByOne(visit, order, end);
  }

  await settle(visit);

  const went = { path, showedPage: !showedPage && (await showsPage()) };

  return [went, ...(await answersOneByOne(visit, order))];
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

async function loadInOrder(visit: Visit, order: ReadonlyArray<string>) {
  visit.network.holdAnswers();
  await open(visit);

  const went = await answersOneByOne(visit, order);

  visit.network.letAnswersThrough();

  return { went, shifts: await visit.page.evaluate(() => window.screenCheck.takeShifts()) };
}

const otherWayRound = (went: ReadonlyArray<Went>) =>
  went
    .toReversed()
    .toSorted((one, other) => Number(other.showedPage) - Number(one.showedPage))
    .map(({ path }) => path);

async function loadFaults(visit: Visit): Promise<Array<Finding>> {
  const { at, network, page } = visit;
  const { shifts, went } = await loadInOrder(visit, []);
  const other = await loadInOrder(visit, otherWayRound(went));
  const onData = [...shifts, ...other.shifts];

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
  const now = page.viewportSize()?.height ?? size.height;
  const height = Math.min(TALLEST, now + hidden);

  if (height === now) return;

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
      await grow(visit);
      add(name, await shapeFaults(visit));
      add(`${name}-forced`, await forcedFaults(visit));
    }

    add(
      `${name}-${theme}`,
      await page.evaluate(() => [
        ...window.screenCheck.canvasFaults(),
        ...window.screenCheck.inkFaults(),
        ...window.screenCheck.markFaults(),
      ]),
    );
  });

  return found;
}

export async function partFaults(visit: Visit): Promise<Array<Finding>> {
  const { isPhone, looks, page } = visit;
  const found: Array<Finding> = [];

  await sequence([...looks.styles], async (style) => {
    await sequence(looks.themes, async (theme) => {
      await show(visit, { ...looks.first, ...style, theme });

      const at = [visit.at, ...Object.values(style), theme].join("-");
      const faults = await page.evaluate(
        (phone) => [
          ...window.screenCheck.inkFaults(),
          ...window.screenCheck.markFaults(),
          ...window.screenCheck.controlFaults(phone),
        ],
        isPhone,
      );

      found.push(...faults.map(({ rule, what }) => ({ rule, at, what })));
    });
  });
  await show(visit, looks.first);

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
  await sequence([...looks.styles], async (style) => {
    findings.push(...(await styleFaults(visit, style)));
  });

  return { findings, controls };
}
