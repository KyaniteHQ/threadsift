import type { Locator, Page, Request, Route } from "@playwright/test";
import type { z } from "zod";

import { OWNER_KEY_BYTES, OWNER_KEY_PREFIX } from "../../src/core/contract/access-contract.ts";
import { OwnerKeyResponseSchema } from "../../src/core/contract/access-wire.ts";
import type {
  ProposalPage,
  ProposalStateSchema,
} from "../../src/core/contract/proposal-contract.ts";
import { sequence } from "../sample-instance/sequence.ts";
import type { Fault } from "./page/elements.ts";
import type { ScreenCheck } from "./page/main.ts";
import type { Control } from "./page/moves.ts";
import type { TextSizes } from "./page/stress.ts";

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
  readonly savePath: string;
  readonly first: Look;
  readonly styles: ReadonlyArray<Look>;
  readonly themes: ReadonlyArray<string>;
  readonly textSizes: TextSizes;
  readonly seededNames: ReadonlyArray<string>;
}

interface Held {
  readonly request: Request;
  readonly path: string;
  readonly go: () => void;
}

export interface Landmark {
  readonly role: Parameters<Page["getByRole"]>[0];
  readonly name: string;
}

export type Landmarks = readonly [Landmark, ...Array<Landmark>];

export interface Visit {
  readonly page: Page;
  readonly at: string;
  readonly path: string;
  readonly shows: Landmarks;
  readonly turn: number;
  readonly isPhone: boolean;
  readonly size: { readonly width: number; readonly height: number };
  readonly looks: Looks;
  readonly network: Network;
}

export const FLOORS = { target: 0, text: 12, nearEdge: 0 } as const;
export const TOUCH_FLOORS = { ...FLOORS, target: 44 } as const;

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
const STEP_MS = 1500;
const LOAD_MS = 15_000;
const NARROWEST = 320;

const GIVEN_UP = "net::ERR_ABORTED";
const NOT_SIGNED_IN = 401;
const NOT_THERE = 404;
const NEW_IMPORT = /^\/api\/imports\/list-/u;

const isFace = (request: Request) =>
  request.resourceType() === "font" || new URL(request.url()).pathname.endsWith(".woff2");

const byRule = (rule: string, all: ReadonlyArray<string>) => all.map((what) => ({ rule, what }));

export class Network {
  givesKeys = false;
  readonly refused = new Set<string>();
  #hasRefusedKey = false;
  #refusing = Promise.resolve();
  readonly #isSignedIn: boolean;
  readonly #failures = new Map<string, Fault>();
  readonly #open = new Set<Request>();
  readonly #waiting: Array<() => void> = [];
  #answers: Array<Held> | null = [];
  #faces: Array<Held> | null = [];

  readonly #host: string;
  readonly #proposals: ProposalPage | undefined;

  constructor(base: string, isSignedIn: boolean, proposals?: ProposalPage) {
    this.#host = new URL(base).host;
    this.#isSignedIn = isSignedIn;
    this.#proposals = proposals;
  }

  get hasRefusedKey(): boolean {
    return this.#hasRefusedKey;
  }

  get failures(): Array<Fault> {
    return [...this.#failures.values()];
  }

  #fail(request: Request, why: string): void {
    const { host, origin, pathname } = new URL(request.url());
    const fault =
      host === this.#host
        ? { rule: isFace(request) ? "failed-font" : "failed-read", what: `${pathname} ${why}` }
        : { rule: "outside-request", what: `the page asks ${origin}` };

    this.#failures.set(fault.rule + fault.what, fault);
  }

  async watch(page: Page): Promise<void> {
    page.on("response", (response) => {
      const request = response.request();
      const isKnown =
        (response.status() === NOT_SIGNED_IN && !this.#isSignedIn) ||
        (response.status() === NOT_THERE && NEW_IMPORT.test(new URL(request.url()).pathname));

      if (!response.ok() && request.method() === "GET" && !isKnown) {
        this.#fail(request, `answered ${String(response.status())}`);
      }
    });
    page.on("requestfailed", (request) => {
      const why = request.failure()?.errorText ?? "an unknown error";

      if (why !== GIVEN_UP) this.#fail(request, `got no answer, ${why}`);
    });
    page.on("request", (request) => {
      if (!isFace(request)) this.#open.add(request);
    });
    const close = (request: Request) => {
      this.#open.delete(request);
      this.#tellIfQuiet();
    };

    page.on("requestfinished", close);
    page.on("requestfailed", close);
    await page.route(/\/api\/|\.woff2/u, (route) => this.#answer(route));
    await page.route(
      new RegExp(`^https?://(?!${this.#host.replaceAll(".", String.raw`\.`)}/)`, "u"),
      (route) => route.abort("addressunreachable"),
    );
  }

  async #answer(route: Route): Promise<void> {
    const { pathname } = new URL(route.request().url());

    const method = route.request().method();
    const makesToken = method === "POST" && GIVES_TOKEN.test(pathname);

    if (method !== "GET" && !makesToken) {
      await this.#refusing;
      this.refused.add(pathname);

      if (GIVES_KEY.test(pathname)) {
        this.#hasRefusedKey = true;

        if (this.givesKeys) {
          await route.fulfill({ json: NEW_KEY });

          return;
        }
      }

      await route.fulfill({
        status: 500,
        json: { error: "refused by the walk" },
      });

      return;
    }

    const line = isFace(route.request()) ? this.#faces : this.#answers;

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
    this.refused.clear();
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

export const dressAndSettle = async () => {
  await window.screenCheck.dressed();
  await window.screenCheck.still();
};

async function open(visit: Visit): Promise<void> {
  await visit.page.goto("about:blank");
  visit.network.forgetLastPage();
  await visit.page.goto(visit.path, { waitUntil: "commit" });
  await visit.page.locator(".app").first().waitFor({ state: "attached" });
  await visit.page.addScriptTag({ type: "module", url: MAIN });
}

const isSeen = (locator: Locator) => locator.first().isVisible();

export async function arrivalFaults({ at, page, path, shows }: Visit): Promise<Array<Finding>> {
  const missing = await Promise.all(
    shows.map(async ({ name, role }) =>
      (await isSeen(page.getByRole(role, { name }))) ? [] : [`shows no ${role} "${name}"`],
    ),
  );
  const { pathname, search } = new URL(page.url());

  return byRule("wrong-screen", [
    ...missing.flat(),
    ...(pathname + search === path ? [] : [`went on to ${pathname}${search}`]),
    ...((await isSeen(page.locator("main[aria-busy='true']"))) ? ["is still busy"] : []),
  ]).map(({ rule, what }) => ({ rule, at, what: `${path} ${what}` }));
}

export async function openPlainly(visit: Visit): Promise<void> {
  visit.network.letAnswersThrough();
  visit.network.letFacesThrough();
  await visit.page.setViewportSize(visit.size);
  await open(visit);
  await settle(visit);
  await visit.page.evaluate(dressAndSettle);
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
  await page.evaluate(dressAndSettle);

  await page.evaluate(() => window.screenCheck.takeShifts());
  await settle(visit);
  await page.evaluate(() => window.screenCheck.latestPart());
  await page.evaluate(dressAndSettle);

  const late = await page.evaluate(() => window.screenCheck.takeShifts());

  return [
    ...(await arrivalFaults(visit)),
    ...onData.concat(late).map((what) => ({ rule: "shift", at, what })),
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

const show = async ({ looks, page }: Visit, shown: Look) => {
  await page.evaluate(([key, next]) => window.screenCheck.showLook(key, next), [
    looks.storageKey,
    shown,
  ] as const);
  await page.evaluate(dressAndSettle);
};

export const smallFieldFaults = ({ isPhone, looks, page }: Visit) =>
  isPhone
    ? page.evaluate((sizes) => window.screenCheck.smallFields(sizes), looks.textSizes)
    : Promise.resolve([]);

const turnLook = ({ isPhone, looks, turn }: Visit) =>
  looks.styles[(turn + (isPhone ? 2 : 0)) % looks.styles.length];

function grownFaults(visit: Visit, style: Look) {
  const isOwnTurn = style === turnLook(visit);
  const isSeenAlready = Object.entries(style).every(([key, id]) => visit.looks.first[key] === id);

  return isOwnTurn && !isSeenAlready
    ? visit.page.evaluate(
        (names) => [...window.screenCheck.grownData(names), ...window.screenCheck.bigTextSpills()],
        visit.looks.seededNames,
      )
    : Promise.resolve([]);
}

async function narrowFaults(visit: Visit) {
  const { page, size } = visit;

  await page.evaluate((width) => {
    window.screenCheck.narrowForOneTask(width);
  }, NARROWEST);
  await settle(visit);

  const afterOneTask = await page.evaluate(() => window.screenCheck.forgottenPlaces());

  await page.setViewportSize({ width: NARROWEST, height: size.height });
  await settle(visit);
  await page.setViewportSize(size);
  await settle(visit);
  await page.evaluate(dressAndSettle);

  const afterResize = await page.evaluate(() => window.screenCheck.forgottenPlaces());
  const told = new Set(afterOneTask.map(({ what }) => what));

  return afterOneTask.concat(afterResize.filter(({ what }) => !told.has(what)));
}

async function shapeFaults(visit: Visit) {
  const { isPhone, page } = visit;
  const { cutText, sideways, smallTargets, smallText } = await page.evaluate(
    (floors) => window.screenCheck.measure(floors),
    isPhone ? TOUCH_FLOORS : FLOORS,
  );

  return [
    byRule("sideways", sideways),
    byRule("cut-text", cutText),
    byRule("small-text", smallText),
    byRule("small-target", smallTargets),
    await page.evaluate(() => window.screenCheck.boxFaults()),
    await smallFieldFaults(visit),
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
      await page.evaluate(dressAndSettle);
      add(name, await shapeFaults(visit));
      add(name, await grownFaults(visit, style));
      add(`${name}-forced`, await forcedFaults(visit));
    }

    add(
      `${name}-${theme}`,
      await page.evaluate(() => [
        ...window.screenCheck.canvasFaults(),
        ...window.screenCheck.inkFaults(),
        ...window.screenCheck.markFaults(),
        ...window.screenCheck.controlFaults(),
      ]),
    );
  });

  return found;
}

export async function partFaults(visit: Visit): Promise<Array<Finding>> {
  const { looks, page } = visit;
  const found: Array<Finding> = [];

  await sequence([...looks.styles], async (style) => {
    await sequence(looks.themes, async (theme) => {
      await show(visit, { ...looks.first, ...style, theme });

      const at = [visit.at, ...Object.values(style), theme].join("-");
      const faults = await page.evaluate(() => [
        ...window.screenCheck.inkFaults(),
        ...window.screenCheck.markFaults(),
        ...window.screenCheck.controlFaults(),
      ]);
      const [small, grown] =
        theme === looks.themes[0]
          ? [await smallFieldFaults(visit), await grownFaults(visit, style)]
          : [[], []];

      found.push(...faults.concat(small, grown).map(({ rule, what }) => ({ rule, at, what })));
    });
  });
  await show(visit, looks.first);

  return found;
}

export const requestFaults = ({ at, network }: Visit): Array<Finding> =>
  network.failures.map(({ rule, what }) => ({ rule, at, what }));

export interface Seen {
  readonly findings: ReadonlyArray<Finding>;
  readonly controls: ReadonlyArray<Control>;
}

export async function controlsOn(visit: Visit): Promise<Seen> {
  await openPlainly(visit);

  return { findings: [], controls: await visit.page.evaluate(() => window.screenCheck.controls()) };
}

export async function inspectScreen(visit: Visit): Promise<Seen> {
  const { at, looks, page } = visit;
  const findings = await loadFaults(visit);
  const controls = await page.evaluate(() => window.screenCheck.controls());
  const asSeen = await page.evaluate(
    (names) => [
      ...window.screenCheck.boxFaults(),
      ...window.screenCheck.controlFaults(),
      ...window.screenCheck.grownData(names),
      ...window.screenCheck.bigTextSpills(),
    ],
    looks.seededNames,
  );
  const narrowed = await narrowFaults(visit);

  findings.push(...asSeen.concat(narrowed).map(({ rule, what }) => ({ rule, at, what })));
  await sequence([...looks.styles], async (style) => {
    findings.push(...(await styleFaults(visit, style)));
  });
  findings.push(...requestFaults(visit));

  return { findings, controls };
}
