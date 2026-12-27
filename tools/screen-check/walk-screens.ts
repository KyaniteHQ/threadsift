import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";

import type { Browser, Route } from "@playwright/test";

import type { ProposalPage } from "../../src/core/contract/proposal-contract.ts";
import type { Control } from "./page/moves.ts";
import { play } from "./walk-play.ts";
import type { Assigned } from "./walk-play.ts";
import { inspectScreen, Network } from "./walk-visit.ts";
import type { Finding, Looks, Seen, Visit } from "./walk-visit.ts";

const WIDTHS = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
} as const;

export type Width = keyof typeof WIDTHS;

const isWidth = (name: string): name is Width => Object.hasOwn(WIDTHS, name);

export function widthsNamed(names: ReadonlyArray<string>): ReadonlyArray<Width> {
  const wanted = names.length === 0 ? Object.keys(WIDTHS) : names;

  return wanted.map((name) => {
    if (!isWidth(name)) throw new Error(`The walk knows no width ${name}.`);

    return name;
  });
}

const STEP_MS = 20_000;

export interface WalkScreen {
  readonly name: string;
  readonly path: string;
  readonly base: string;
  readonly cookie: { readonly name: string; readonly value: string } | null;
  readonly proposals?: ProposalPage;
}

export interface WalkPlan {
  readonly screens: ReadonlyArray<WalkScreen>;
  readonly looks: Looks;
  readonly atOnce: number;
  readonly widths: ReadonlyArray<Width>;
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

async function atStop<Result>(
  browser: Browser,
  { screen, width }: Stop,
  looks: Looks,
  work: (visit: Visit) => Promise<Result>,
): Promise<Result> {
  const size = WIDTHS[width];
  const isPhone = width === "phone";
  const context = await browser.newContext({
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
      origins: [
        {
          origin: screen.base,
          localStorage: [{ name: looks.storageKey, value: JSON.stringify(looks.first) }],
        },
      ],
    },
  });

  context.setDefaultTimeout(STEP_MS);

  try {
    await context.grantPermissions(["clipboard-write"]);
    await context.route("**/__screen-check/**", serveOwnModule);

    const page = await context.newPage();
    const network = new Network(screen.cookie !== null, screen.proposals);
    const at = `${screen.name}-${width}`;

    await network.watch(page);

    try {
      return await work({ page, at, path: screen.path, isPhone, size, looks, network });
    } catch (error) {
      throw new Error(`The walk stopped at ${at}.`, { cause: error });
    }
  } finally {
    await context.close();
  }
}

async function inTurns<Item, Result>(
  items: ReadonlyArray<Item>,
  atOnce: number,
  work: (item: Item) => Promise<Result>,
): Promise<Array<Result>> {
  const results: Array<Promise<Result>> = [];
  const waiting = items.values();

  const next = async (): Promise<void> => {
    const { done, value } = waiting.next();

    if (done === true) return;

    const result = work(value);

    results[items.indexOf(value)] = result;
    await result;
    await next();
  };

  await Promise.all(Array.from({ length: atOnce }, next));

  return Promise.all(results);
}

function firstSeen(all: ReadonlyArray<Stop & Seen>): Array<Stop & { readonly assigned: Assigned }> {
  const taken = new Set<string>();
  const assign = (width: Width, kind: string, controls: ReadonlyArray<Control>) =>
    controls.filter(({ key }) => {
      const id = `${width} ${kind} ${key}`;
      const isNew = !taken.has(id);

      taken.add(id);

      return isNew;
    });

  return all.map(({ controls, screen, width }) => ({
    screen,
    width,
    assigned: {
      press: assign(width, "press", controls.press),
      type: assign(width, "type", controls.type),
    },
  }));
}

export async function walkScreens(
  browser: Browser,
  { atOnce, looks, screens, widths }: WalkPlan,
): Promise<Array<Finding>> {
  const stops = screens.flatMap((screen) => widths.map((width) => ({ screen, width })));
  const seen = await inTurns(stops, atOnce, async (stop) =>
    Object.assign(await atStop(browser, stop, looks, inspectScreen), stop),
  );
  const toPlay = firstSeen(seen).filter(
    ({ assigned: { press, type } }) => press.length + type.length > 0,
  );

  if (toPlay.length === 0) throw new Error("The walk found no screen with a control to press.");

  const played = await inTurns(toPlay, atOnce, ({ assigned, ...stop }) =>
    atStop(browser, stop, looks, (visit) => play(visit, assigned)),
  );

  return [...seen.flatMap(({ findings }) => findings), ...played.flat()];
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
