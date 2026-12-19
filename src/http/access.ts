import type { OpenAPIHono } from "@hono/zod-openapi";
import type { MiddlewareHandler, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { defineMiddleware } from "hono/handler";
import type { BlankEnv, Env, H } from "hono/types";

import type { Scope } from "../core/contract/agent-token-contract.ts";
import { DEMO_REFUSAL, codedRefusal } from "../core/contract/error-wire.ts";
import { byteSize } from "../core/contract/format.ts";
import {
  BODY_LIMIT_BYTES,
  ITEM_REQUEST_BYTES,
  RESTORE_PART_BYTES,
  RESULT_BODY_BYTES,
} from "../core/contract/limits.ts";
import type { Ports } from "../core/kernel/ports.ts";
import { admit } from "./access-steps.ts";
import type { CallbackEnv, Ctx, OriginCheck, Plan } from "./access-steps.ts";
import { releaseHeadBody } from "./head-body.ts";
import { READ_METHODS } from "./policy-check.ts";
import { answerFailure } from "./refusals.ts";
import { applyCache } from "./response-headers.ts";
import type { CacheKind } from "./response-headers.ts";
import { callbackTask } from "./task-credential.ts";
import { unroutedPlan } from "./unrouted.ts";

declare module "hono" {
  interface ContextVariableMap {
    ports: Ports;
  }
}

interface Cap {
  readonly bytes: number;
  readonly label: string;
}

function sizedCap(bytes: number): Cap {
  return { bytes, label: byteSize(bytes) };
}

const DEFAULT_CAP = sizedCap(BODY_LIMIT_BYTES);

export const ITEM_CAP = sizedCap(ITEM_REQUEST_BYTES);

export const RESULT_CAP = sizedCap(RESULT_BODY_BYTES);

export const PART_CAP: Cap = { bytes: RESTORE_PART_BYTES, label: "the part size" };

function tooLarge({ label }: Readonly<Cap>): string {
  return `The request body is larger than ${label}`;
}

function capOf(cap: Readonly<Cap>): MiddlewareHandler {
  return bodyLimit({
    maxSize: cap.bytes,
    onError: (c) => c.json(codedRefusal("too-large", tooLarge(cap)), 413),
  });
}

type Who = "owner" | "anyone" | "callback" | "self" | Scope;

interface Limits {
  readonly demoRead?: boolean;
  readonly body?: Cap;
  readonly cache?: CacheKind;
  readonly signedOutNavigation?: string;
}

export type Gate<E extends object, W extends string> = MiddlewareHandler<E> & {
  readonly who: W;
};

const GATES = new WeakMap<object, string>();

const DEMO_READS = new WeakSet<object>();

export function demoReadOf(handler: H): boolean {
  return DEMO_READS.has(handler);
}

const CAPS = new WeakMap<object, Cap>();

const CACHES = new WeakMap<object, CacheKind>();

const PORTS = new WeakSet<object>();

function originCheck(who: string): OriginCheck {
  if (who === "self" || who === "unrouted") return "none";

  return who === "anyone" || who === "callback" ? "always" : "unless-authorization";
}

export function originCheckOf(handler: H): OriginCheck {
  const who = GATES.get(handler);

  return who === undefined ? "none" : originCheck(who);
}

function planOf(who: Who, limits: Limits): Plan {
  const demo = limits.demoRead === true ? "read" : "refuse";
  const cache = limits.cache ?? null;
  const csrf = originCheck(who);

  if (who === "self") return { demo, credentials: null, csrf, after: "next", cache };

  if (who === "callback") return { demo, credentials: null, csrf, after: "credential", cache };

  return { demo, credentials: who === "anyone" ? null : who, csrf, after: "next", cache };
}

async function lookup(c: Ctx) {
  try {
    return await callbackTask(c);
  } catch (error) {
    if (error instanceof Error) return answerFailure(error, c);

    throw error;
  }
}

async function credentialed(c: Ctx, plan: Readonly<Plan>): Promise<Response | undefined> {
  if (plan.after === "next") return undefined;

  const task = await lookup(c);

  if (task instanceof Response) return task;

  c.set("callbackTask", task);

  return undefined;
}

async function answerOf(
  c: Ctx,
  plan: Readonly<Plan>,
  cap: MiddlewareHandler,
  next: Next,
): Promise<Response | undefined> {
  try {
    const refusal = await admit(c, plan);

    if (refusal !== undefined) return refusal;

    const credentialRefusal = await credentialed(c, plan);

    if (credentialRefusal !== undefined) return credentialRefusal;

    const capped = await cap(c, next);

    return capped instanceof Response ? capped : undefined;
  } catch (error) {
    if (error instanceof Error) return answerFailure(error, c);

    throw error;
  }
}

function signedOutAnswer(
  c: Ctx,
  answer: Response | undefined,
  address: string | undefined,
): Response | undefined {
  const navigating =
    address !== undefined &&
    answer?.status === 401 &&
    c.req.method === "GET" &&
    c.req.header("authorization") === undefined &&
    c.req.header("sec-fetch-mode") === "navigate";

  return navigating ? new Response(null, { status: 303, headers: { location: address } }) : answer;
}

function demoRefusal(c: Ctx): Response {
  return c.json({ error: DEMO_REFUSAL }, 403);
}

async function demoAnswer(c: Ctx, plan: Readonly<Plan>, next: Next): Promise<Response | undefined> {
  if (plan.demo !== "read" || !READ_METHODS.has(c.req.method) || c.req.method === "HEAD") {
    return demoRefusal(c);
  }
  c.set("principal", { kind: "visitor" });
  await next();
  return undefined;
}

function gated<E extends Env>(
  who: string,
  body: Cap,
  planAt: (c: Ctx) => Plan,
  signedOutNavigation?: string,
): MiddlewareHandler<E> {
  const cap = capOf(body);

  const middleware = defineMiddleware<E>(async (c, next) => {
    const plan = planAt(c);
    const answer = c.get("ports").config.demoMode
      ? await demoAnswer(c, plan, next)
      : signedOutAnswer(c, await answerOf(c, plan, cap, next), signedOutNavigation);

    applyCache(answer ?? c.res, plan.cache ?? (c.get("ports").config.demoMode ? "no-store" : null));

    return answer;
  });

  GATES.set(middleware, who);
  CAPS.set(middleware, body);

  return middleware;
}

function gateOf<E extends Env, W extends Who>(who: W, limits: Limits): Gate<E, W> {
  const { body = DEFAULT_CAP, cache, signedOutNavigation } = limits;
  const plan = planOf(who, limits);
  const middleware = gated<E>(who, body, () => plan, signedOutNavigation);

  if (plan.demo === "read") DEMO_READS.add(middleware);
  if (cache !== undefined) CACHES.set(middleware, cache);

  return Object.assign(middleware, { who });
}

export function access(who: "callback", limits?: Limits): Gate<CallbackEnv, "callback">;
export function access<W extends Exclude<Who, "callback">>(
  who: W,
  limits?: Limits,
): Gate<BlankEnv, W>;
export function access(who: Who, limits: Limits = {}) {
  return who === "callback"
    ? gateOf<CallbackEnv, "callback">(who, limits)
    : gateOf<BlankEnv, Exclude<Who, "callback">>(who, limits);
}

function routeCacheAt(
  app: OpenAPIHono,
  methods: ReadonlyArray<string>,
  path: string,
): CacheKind | null {
  for (const method of methods) {
    for (const [[handler]] of app.router.match(method, path)[0]) {
      const kind = CACHES.get(handler);

      if (kind !== undefined) return kind;
    }
  }

  return null;
}

export function unrouted(app: OpenAPIHono): Gate<BlankEnv, "unrouted"> {
  let methods: ReadonlyArray<string> | undefined;

  const middleware = gated<BlankEnv>("unrouted", DEFAULT_CAP, (c) =>
    unroutedPlan(c.req.path, (path) => {
      methods ??= [...new Set(app.routes.map((route) => route.method))];

      return routeCacheAt(app, methods, path);
    }),
  );

  return Object.assign(middleware, { who: "unrouted" as const });
}

export function ownCheck<E extends Env>(check: MiddlewareHandler<E>): Gate<E, "self"> {
  const plan = planOf("self", {});
  const middleware = defineMiddleware<E>((c, next) =>
    c.get("ports").config.demoMode ? demoAnswer(c, plan, next) : check(c, next),
  );

  GATES.set(middleware, "self");

  return Object.assign(middleware, { who: "self" as const });
}

export function withPorts(ports: Ports): MiddlewareHandler {
  const middleware = defineMiddleware(async (c, next) => {
    c.set("ports", ports);

    await next();
    await releaseHeadBody(c);
  });

  PORTS.add(middleware);

  return middleware;
}

export function whoOf(handler: H): string | undefined {
  return GATES.get(handler);
}

export function tooLargeOf(handler: H): string | undefined {
  const cap = CAPS.get(handler);

  return cap === undefined ? undefined : tooLarge(cap);
}

export function holdsPorts(handler: H): boolean {
  return PORTS.has(handler);
}
