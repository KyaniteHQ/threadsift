import type { H, RouterRoute } from "hono/types";

import { SCOPES } from "../core/contract/agent-token-contract.ts";
import { holdsPorts, whoOf } from "./access.ts";

export const READ_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD"]);

function mismatch(method: string, who: string): string | null {
  if (!SCOPES.some((scope) => scope === who)) return null;

  const fits = method !== "ALL" && READ_METHODS.has(method) === (who === "read");

  return fits ? null : `${method} names the ${who} scope`;
}

function problemsOf(key: string, handlers: ReadonlyArray<H>): Array<string> {
  const [first] = handlers;
  const method = key.slice(0, key.indexOf(" "));
  const wrong = handlers.flatMap((handler) => mismatch(method, whoOf(handler) ?? "") ?? []);

  return [
    ...(first === undefined || whoOf(first) === undefined
      ? [`${key} does not start with access(...)`]
      : []),
    ...wrong.map((text) => `${key}: ${text}`),
  ];
}

export function handlersByRoute(
  routes: ReadonlyArray<Readonly<RouterRoute>>,
): ReadonlyMap<string, ReadonlyArray<H>> {
  const grouped = new Map<string, Array<H>>();

  for (const { method, path, handler } of routes) {
    const key = `${method} ${path}`;

    grouped.set(key, [...(grouped.get(key) ?? []), handler]);
  }

  return grouped;
}

export function verifyPolicies(
  app: Readonly<{ routes: ReadonlyArray<Readonly<RouterRoute>> }>,
): void {
  const [ports, ...entries] = app.routes;
  const groups = handlersByRoute(entries.filter(({ handler }) => !holdsPorts(handler)));

  const problems = [
    ...(ports !== undefined && holdsPorts(ports.handler) ? [] : ["withPorts(...) is not first"]),
    ...[...groups].flatMap(([key, handlers]) => problemsOf(key, handlers)),
  ];

  if (problems.length > 0) {
    throw new Error(`Route access is missing or does not fit its method: ${problems.join(", ")}`);
  }
}
