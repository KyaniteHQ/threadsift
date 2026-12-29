import { errors } from "@playwright/test";
import type { Browser, Request, Route } from "@playwright/test";
import { z } from "zod";

import { RESTORING_CODE, RESTORING_REFUSAL } from "../../src/core/contract/restore-contract.ts";
import type { Instance } from "../sample-instance/instance.ts";
import type { ActCheck } from "./page/act.ts";
import { atStop } from "./walk-screens.ts";
import type { Turns, WalkScreen } from "./walk-screens.ts";
import type { Finding, Looks, Visit } from "./walk-visit.ts";

declare global {
  interface Window {
    actCheck: ActCheck;
    actPending: () => number;
    actIdle: () => Promise<void>;
  }
}

const CALM_MS = 1500;
const ARRIVE_MS = 5000;
export const SESSION = "/api/session";
const SIGNS_OUT = "/api/logout";
const SAVES_UNASKED = /^\/api\/items\/\d+\/reading-progress$/u;
const SIGNED_OUT = { state: "signed-out", needsOwnerKey: false, resetWay: "environment" } as const;

const DescriptionSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
  components: z.object({ schemas: z.record(z.string(), z.unknown()) }),
});
const OperationSchema = z.object({ responses: z.record(z.string(), z.unknown()) });
const SCHEMA_NAME = /#\/components\/schemas\/(?<name>[^"]+)/gu;
const PARAMETER = /\{[^}]+\}/gu;

export interface Route503 {
  readonly method: string;
  readonly template: string;
  readonly matches: (path: string) => boolean;
}

export async function restoringRoutes(instance: Readonly<Instance>): Promise<Array<Route503>> {
  const { components, paths } = DescriptionSchema.parse(
    await instance.send("GET", "/api/openapi.json"),
  );
  const whole = (value: unknown) => {
    const text = JSON.stringify(value);
    const named = [...text.matchAll(SCHEMA_NAME)].map(
      ({ groups }) => components.schemas[groups?.["name"] ?? ""],
    );

    return text + JSON.stringify(named);
  };

  return Object.entries(paths).flatMap(([template, operations]) =>
    Object.entries(operations).flatMap(([method, operation]) => {
      const refusal = OperationSchema.safeParse(operation).data?.responses["503"];

      if (refusal === undefined || !whole(refusal).includes(`"${RESTORING_CODE}"`)) return [];

      const shape = new RegExp(`^${template.replaceAll(PARAMETER, "[^/]+")}$`, "u");

      return [{ method: method.toUpperCase(), template, matches: (path) => shape.test(path) }];
    }),
  );
}

export interface Write {
  readonly method: string;
  readonly path: string;
  readonly body: string;
}

export interface Stage {
  readonly visit: Visit;
  readonly writes: Array<Write>;
  readonly reads: Array<string>;
  readonly unanswered: Map<Request, string>;
  refusal: "restore" | "failure";
  held: string | null;
  isSignedOut: boolean;
  readonly missing: Set<string>;
}

export interface Crew {
  readonly browser: Browser;
  readonly turns: Turns;
  readonly looks: Looks;
  readonly restoring: ReadonlyArray<Route503>;
  readonly screens: ReadonlyArray<WalkScreen>;
}

export const asked = (writes: ReadonlyArray<Write>) =>
  writes.filter(({ path }) => !SAVES_UNASKED.test(path));

export const signsOut = ({ path }: Write) => path.startsWith(SIGNS_OUT);

export const withoutNumbers = (path: string) => path.replaceAll(/\d+/gu, "0");

export const callOf = ({ method, path }: Write) => `${method} ${withoutNumbers(path)}`;

export const isHeldForRestore = (crew: Pick<Crew, "restoring">, { method, path }: Write) =>
  crew.restoring.some((route) => route.method === method && route.matches(path));

async function answer(crew: Crew, stage: Stage, route: Route): Promise<void> {
  const request = route.request();
  const method = request.method();
  const { pathname } = new URL(request.url());

  if (method === "GET") {
    if (pathname === stage.held) return;

    await (stage.isSignedOut && pathname === SESSION
      ? route.fulfill({ json: SIGNED_OUT })
      : route.fallback());

    return;
  }

  const write = { method, path: pathname, body: request.postData() ?? "" };

  stage.writes.push(write);

  if (signsOut(write)) {
    stage.isSignedOut = true;
    await route.fulfill({ status: 204 });

    return;
  }

  await route.fulfill(
    stage.refusal === "restore" && isHeldForRestore(crew, write)
      ? { status: 503, json: RESTORING_REFUSAL }
      : { status: 500, json: { error: "refused by the walk" } },
  );
}

function countWork(): void {
  const waiting: Array<() => void> = [];
  let pending = 0;
  const begin = () => {
    let isOpen = true;

    pending += 1;

    return () => {
      if (!isOpen) return;
      isOpen = false;
      pending -= 1;
      if (pending === 0) for (const tell of waiting.splice(0)) tell();
    };
  };
  const during = <Result>(work: Promise<Result>) => work.finally(begin());
  const watched = (response: Response): Response => {
    const read = response.json.bind(response);
    const copy = response.clone.bind(response);

    response.json = () => during(read());
    response.clone = () => watched(copy());

    return response;
  };
  const send = window.fetch.bind(window);

  window.fetch = async (...all) => watched(await during(send(...all)));
  window.actPending = () => pending;
  window.actIdle = () =>
    new Promise<void>((tell) => {
      if (pending === 0) tell();
      else waiting.push(tell);
    });

  if (!window.isSecureContext) return;

  const digest = crypto.subtle.digest.bind(crypto.subtle);
  const ask = navigator.locks.request.bind(navigator.locks);

  crypto.subtle.digest = (...all) => during(digest(...all));
  Object.defineProperty(navigator.locks, "request", {
    value: (
      name: string,
      ...given: [LockGrantedCallback<unknown>] | [LockOptions, LockGrantedCallback<unknown>]
    ) => {
      const [options, run] = given.length === 1 ? [{}, given[0]] : given;
      const granted = begin();

      return ask(name, options, (lock) => {
        granted();

        return run(lock);
      }).finally(granted);
    },
  });
}

const ACT = "/__screen-check/page/act.ts";

export async function inject({ visit }: Stage): Promise<void> {
  await visit.page.addScriptTag({ type: "module", url: ACT });
}

export async function load({ visit, unanswered }: Stage, path: string): Promise<void> {
  await visit.page.goto("about:blank");
  unanswered.clear();
  visit.network.forgetLastPage();
  visit.network.letAnswersThrough();
  visit.network.letFacesThrough();
  await visit.page.goto(path, { waitUntil: "commit" });
  await visit.page.locator(".app").first().waitFor({ state: "attached" });
}

export async function rest({ visit }: Stage): Promise<void> {
  await visit.network.quiet();
  await visit.page.evaluate(async (limit) => {
    await window.actCheck.idle();
    await window.actCheck.calm(2, limit);
    await window.actCheck.idle();
  }, CALM_MS);

  if (!visit.network.isQuiet) await visit.network.quiet();
}

export async function open(stage: Stage): Promise<void> {
  stage.held = null;
  stage.isSignedOut = false;
  stage.writes.length = 0;
  stage.reads.length = 0;
  await load(stage, stage.visit.path);
  await inject(stage);
  await arrived(stage);
  await rest(stage);
}

async function arrived({ visit, missing }: Stage): Promise<void> {
  await Promise.all(
    visit.shows.map(({ name, role }) =>
      visit.page
        .getByRole(role, { name })
        .first()
        .waitFor({ timeout: ARRIVE_MS })
        .catch((error: unknown) => {
          if (!(error instanceof errors.TimeoutError)) throw error;

          missing.add(`never shows the ${role} "${name}"`);
        }),
    ),
  );
}

export const HELD_MS = 3000;
export const LOOK_AGAIN_MS = 25;

export async function settledWithout(stage: Stage, end = Date.now() + HELD_MS): Promise<void> {
  const isWaiting = [...stage.unanswered.values()].some((path) => path !== stage.held);

  if (isWaiting && Date.now() < end) {
    await stage.visit.page.waitForTimeout(LOOK_AGAIN_MS);
    await settledWithout(stage, end);

    return;
  }

  await stage.visit.page.evaluate((limit) => window.actCheck.calm(2, limit), CALM_MS);
}

export function onScreen(
  crew: Crew,
  screen: WalkScreen,
  work: (stage: Stage) => Promise<ReadonlyArray<Finding>>,
  isUrgent = false,
): Promise<ReadonlyArray<Finding>> {
  return crew.turns.take(async () => {
    const { findings } = await atStop(
      crew.browser,
      { screen, width: "desktop" },
      crew.looks,
      async (visit) => {
        const stage: Stage = {
          visit,
          writes: [],
          reads: [],
          unanswered: new Map(),
          refusal: "restore",
          held: null,
          isSignedOut: false,
          missing: new Set(),
        };

        await visit.page.addInitScript(countWork);
        await visit.page.route(/\/api\//u, (route) => answer(crew, stage, route));
        visit.page.on("request", (request: Request) => {
          const { pathname } = new URL(request.url());

          if (request.method() === "GET" && pathname.startsWith("/api/")) {
            stage.reads.push(pathname);
            stage.unanswered.set(request, pathname);
          }
        });
        const answered = (request: Request) => {
          stage.unanswered.delete(request);
        };

        visit.page.on("requestfinished", answered);
        visit.page.on("requestfailed", answered);

        const found = await work(stage);
        const missing = [...stage.missing].map((what) => findingAt(screen, "screen-missing", what));

        return { controls: [], findings: [...found, ...missing] };
      },
    );

    return findings;
  }, isUrgent);
}

export const findingAt = (screen: WalkScreen, rule: string, what: string): Finding => ({
  rule,
  at: screen.name,
  what: `${withoutNumbers(screen.path)} ${what}`,
});

export function subjects(rule: string, seen: number, what: string): ReadonlyArray<Finding> {
  return seen > 0 ? [] : [{ rule, at: "every screen", what: `the walk found no ${what}` }];
}
