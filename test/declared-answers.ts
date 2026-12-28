import assert from "node:assert/strict";

import { getPath } from "hono/utils/url";
import { z } from "zod";

import { demoReadOf } from "../src/http/access.ts";
import type { createApp } from "../src/http/app.ts";
import { servedDocument } from "../src/http/served-document.ts";

type App = ReturnType<typeof createApp>;

const DocumentSchema = z.object({
  paths: z.record(
    z.string(),
    z.record(z.string(), z.object({ responses: z.record(z.string(), z.unknown()).optional() })),
  ),
});

interface Route {
  readonly template: string;
  readonly pattern: RegExp;
  readonly statuses: Readonly<Record<string, ReadonlyArray<string>>>;
}

const served = new Map<string, ReadonlyArray<Route>>();

function parametersIn(template: string): number {
  return template.split("{").length;
}

function contractOf(app: App, demo: boolean): string {
  const declared = app.openAPIRegistry.definitions.flatMap((definition) =>
    definition.type === "route"
      ? [[definition.route.method, definition.route.path, Object.keys(definition.route.responses)]]
      : [],
  );
  const publicReads = app.routes.filter((route) => demo && demoReadOf(route.handler));

  return JSON.stringify([demo, declared, publicReads.map((route) => route.path)]);
}

function routesOf(app: App, demo: boolean): ReadonlyArray<Route> {
  const key = contractOf(app, demo);
  const known = served.get(key);

  if (known !== undefined) return known;

  const { paths } = DocumentSchema.parse(JSON.parse(servedDocument(app, demo)));
  const routes = Object.entries(paths)
    .toSorted(([left], [right]) => parametersIn(left) - parametersIn(right))
    .map(([template, operations]) => ({
      template,
      pattern: new RegExp(`^${template.replaceAll(/\{[^}]+\}/gu, "[^/]+")}$`, "u"),
      statuses: Object.fromEntries(
        Object.entries(operations).map(([method, { responses = {} }]) => [
          method,
          Object.keys(responses),
        ]),
      ),
    }));

  served.set(key, routes);

  return routes;
}

function requireDeclared(routes: ReadonlyArray<Route>, request: Request, status: number): void {
  const pathname = getPath(request);
  const method = (request.method === "HEAD" ? "GET" : request.method).toLowerCase();
  const route = routes.find(
    ({ pattern, statuses }) => pattern.test(pathname) && method in statuses,
  );

  if (route === undefined) return;

  const declared = route.statuses[method] ?? [];

  assert.ok(
    declared.includes(String(status)) || declared.includes("default"),
    `the API document declares no ${String(status)} for ${request.method} ${route.template}; declare it on the route`,
  );
}

export function checkAnswers(app: App, demo: boolean): () => void {
  const answer = app.fetch;
  let routes: ReadonlyArray<Route> | null = null;
  let faults = 0;

  app.fetch = async (request, ...rest) => {
    const response = await answer(request, ...rest);

    if (response.status === 500 && faults > 0) {
      faults -= 1;
    } else {
      routes ??= routesOf(app, demo);
      requireDeclared(routes, request, response.status);
    }

    return response;
  };

  return () => {
    faults += 1;
  };
}
