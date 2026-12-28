import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";

import type { Browser, Route } from "@playwright/test";

import type { ProposalPage } from "../../src/core/contract/proposal-contract.ts";
import { bestEffort, withCleanup } from "../../src/core/kernel/failure-log.ts";
import { byDeadline } from "../sample-instance/rig.ts";
import { play } from "./walk-play.ts";
import { controlsOn, inspectScreen, Network } from "./walk-visit.ts";
import type { Finding, Landmarks, Looks, Seen, Visit } from "./walk-visit.ts";

const WIDTHS = {
  phone: { width: 360, height: 780 },
  desktop: { width: 1440, height: 900 },
} as const;

export type Width = keyof typeof WIDTHS;

const isWidth = (name: string): name is Width => Object.hasOwn(WIDTHS, name);

const PART = /^(?<at>\d+)\/(?<of>\d+)$/u;

export interface Part {
  readonly at: number;
  readonly of: number;
}

export function partNamed(names: ReadonlyArray<string>): Part {
  const [{ at, of } = { at: 1, of: 1 }] = names.flatMap((name) => {
    const groups = PART.exec(name)?.groups;

    return groups === undefined ? [] : [{ at: Number(groups["at"]), of: Number(groups["of"]) }];
  });

  if (at < 1 || at > of) throw new Error(`The walk has no part ${String(at)}/${String(of)}.`);

  return { at, of };
}

export function widthsNamed(all: ReadonlyArray<string>): ReadonlyArray<Width> {
  const names = all.filter((name) => !PART.test(name));
  const wanted = names.length === 0 ? Object.keys(WIDTHS) : names;

  return wanted.map((name) => {
    if (!isWidth(name)) throw new Error(`The walk knows no width ${name}.`);

    return name;
  });
}

const STEP_MS = 20_000;
const STOP_MS = 150_000;
const MOST_AT_A_STOP = 8;
const CONTEXT_NOT_CLOSED = { event: "walk-context-not-closed", fields: {} } as const;

export interface WalkScreen {
  readonly name: string;
  readonly path: string;
  readonly shows: Landmarks;
  readonly base: string;
  readonly cookie: { readonly name: string; readonly value: string } | null;
  readonly proposals?: ProposalPage;
}

export interface WalkPlan {
  readonly screens: ReadonlyArray<WalkScreen>;
  readonly looks: Looks;
  readonly atOnce: number;
  readonly widths: ReadonlyArray<Width>;
  readonly part: Part;
}

interface Stop {
  readonly screen: WalkScreen;
  readonly width: Width;
}

async function serveOwnModule(route: Route): Promise<void> {
  const { pathname } = new URL(route.request().url());
  const source = await readFile(
    join(import.meta.dirname, pathname.replace("/__screen-check/", "")),
    "utf8",
  );

  await route.fulfill({ contentType: "text/javascript", body: stripTypeScriptTypes(source) });
}

async function atStop(
  browser: Browser,
  { screen, width }: Stop,
  looks: Looks,
  work: (visit: Visit) => Promise<Seen>,
): Promise<Seen> {
  const size = WIDTHS[width];
  const isPhone = width === "phone";
  const context = await byDeadline(() =>
    browser.newContext({
      baseURL: screen.base,
      bypassCSP: true,
      viewport: size,
      isMobile: isPhone,
      hasTouch: isPhone,
      reducedMotion: "reduce",
      timezoneId: "UTC",
      locale: "en-US",
      storageState: {
        cookies:
          screen.cookie === null
            ? []
            : [
                {
                  ...screen.cookie,
                  domain: "127.0.0.1",
                  path: "/",
                  expires: -1,
                  httpOnly: true,
                  secure: true,
                  sameSite: "Lax",
                },
              ],
        origins: [],
      },
    }),
  );

  context.setDefaultTimeout(STEP_MS);

  const overdue = setTimeout(() => {
    void bestEffort(CONTEXT_NOT_CLOSED, () => context.close());
  }, STOP_MS);
  const visited = async (): Promise<Seen> => {
    await context.addInitScript(
      ([key, look]) => {
        Reflect.deleteProperty(Document.prototype, "startViewTransition");

        const start = window.setTimeout.bind(window);
        const startLater = (run: () => void, wait = 0) =>
          start(run, wait >= 500 ? wait * 20 : wait);

        Object.defineProperty(window, "setTimeout", { value: startLater });
        if (window.location.protocol !== "about:") localStorage.setItem(key, look);
      },
      [looks.storageKey, JSON.stringify(looks.first)] as const,
    );
    await context.grantPermissions(["clipboard-write"]);
    await context.route("**/__screen-check/**", serveOwnModule);

    const page = await context.newPage();
    const network = new Network(screen.base, screen.cookie !== null, screen.proposals);
    const { path, shows } = screen;
    const at = `${screen.name}-${width}`;

    await network.watch(page);

    try {
      return await work({ page, at, path, shows, isPhone, size, looks, network });
    } catch (error) {
      return { controls: [], findings: [{ rule: "walk-stopped", at, what: String(error) }] };
    }
  };

  return withCleanup(CONTEXT_NOT_CLOSED, visited, () => {
    clearTimeout(overdue);

    return context.close();
  });
}

class Turns {
  #free: number;
  readonly #urgent: Array<() => void> = [];
  readonly #waiting: Array<() => void> = [];

  constructor(atOnce: number) {
    this.#free = atOnce;
  }

  async take<Result>(work: () => Promise<Result>, isUrgent = false): Promise<Result> {
    if (this.#free === 0) {
      const { promise, resolve } = Promise.withResolvers<void>();

      (isUrgent ? this.#urgent : this.#waiting).push(resolve);
      await promise;
    } else {
      this.#free -= 1;
    }

    try {
      return await work();
    } finally {
      const next = this.#urgent.shift() ?? this.#waiting.shift();

      if (next === undefined) this.#free += 1;
      else next();
    }
  }
}

const inParts = <Item>(all: ReadonlyArray<Item>): Array<ReadonlyArray<Item>> =>
  Array.from({ length: Math.ceil(all.length / MOST_AT_A_STOP) }, (_part, index) =>
    all.slice(index * MOST_AT_A_STOP, (index + 1) * MOST_AT_A_STOP),
  );

export async function walkScreens(
  browser: Browser,
  { atOnce, looks, part, screens, widths }: WalkPlan,
): Promise<Array<Finding>> {
  if ([looks.styles, looks.themes, screens, widths].some(({ length }) => length === 0)) {
    throw new Error("The walk has no screen, width, Style or Theme to look at.");
  }

  let hasPlayed = false;
  const turns = new Turns(atOnce);
  const own = screens.filter((_screen, index) => index % part.of === part.at - 1);
  const [lead] = screens;
  const found = await Promise.all(
    widths.map(async (width) => {
      const at = (screen: WalkScreen, work: (visit: Visit) => Promise<Seen>, isUrgent = false) =>
        turns.take(() => atStop(browser, { screen, width }, looks, work), isUrgent);
      const before = lead === undefined || own.includes(lead) ? null : at(lead, controlsOn);
      const seen = own.map((screen) => at(screen, inspectScreen));
      const played = own.map(async (screen, index) => {
        const known = new Set((await before)?.controls.map(({ key }) => key));
        const all = await Promise.all(seen.slice(0, index + 1));

        for (const { controls } of all.slice(0, -1)) for (const { key } of controls) known.add(key);

        const fresh = (all.at(-1)?.controls ?? []).filter(({ key }) => !known.has(key));

        for (const { key } of fresh) known.add(key);

        hasPlayed ||= fresh.length > 0;

        return Promise.all(
          inParts(fresh).map((controls) =>
            at(screen, (visit) => play(visit, { controls, known }), true),
          ),
        );
      });

      const inspected = await Promise.all(seen);

      return {
        inspected: inspected.flatMap(({ findings }) => findings),
        played: (await Promise.all(played)).flat().flatMap(({ findings }) => findings),
      };
    }),
  );

  if (!hasPlayed) {
    throw new Error("The walk found no screen with a control to press.");
  }

  return found.flatMap(({ inspected, played }) => inspected.concat(played));
}

export function linesOf(findings: ReadonlyArray<Finding>): Array<string> {
  const groups = Map.groupBy(findings, ({ rule, what }) =>
    `${rule}: ${what}`.replaceAll(/-?\d+(?:\.\d+)?/gu, "0"),
  );

  return [...groups]
    .flatMap(([, all]) => {
      const [first] = all;

      if (first === undefined) return [];

      const places = [...new Set(all.map(({ at }) => at))];
      const more = places.length > 3 ? ` and ${String(places.length - 3)} more` : "";

      return `${first.rule}: ${first.what} (${places.slice(0, 3).join(", ")}${more})`;
    })
    .toSorted((one, other) => one.localeCompare(other));
}
