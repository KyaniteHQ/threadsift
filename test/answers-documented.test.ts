import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { Instance, ORIGIN } from "./instance.ts";

const DocumentSchema = z.object({
  paths: z.record(
    z.string(),
    z.record(z.string(), z.object({ responses: z.record(z.string(), z.unknown()) })),
  ),
});

const JSON_BODY = { "content-type": "application/json" };

const OVER_ANY_LIMIT = { "content-length": String(Number.MAX_SAFE_INTEGER) };

const CALLS = {
  "signed out": { headers: { origin: ORIGIN, ...JSON_BODY }, signedIn: false },
  "a form of another site": {
    headers: { origin: "https://elsewhere.example", "content-type": "text/plain" },
    signedIn: true,
  },
  "JSON that does not parse": { headers: { origin: ORIGIN, ...JSON_BODY }, signedIn: true },
  "a body that is not JSON": {
    headers: { origin: ORIGIN, "content-type": "application/xml" },
    signedIn: true,
  },
  "a body over the limit": {
    headers: { origin: ORIGIN, ...JSON_BODY, ...OVER_ANY_LIMIT },
    signedIn: true,
  },
} as const;

const REFUSED = [400, 401, 403, 413, 415];

const REFUSED_BEFORE_THE_BODY = [
  "POST /api/ai-tasks/{id}/intake 403",
  "POST /api/ai-tasks/{id}/result 403",
];

interface Refusal {
  readonly operation: string;
  readonly call: string;
  readonly status: number;
  readonly listed: boolean;
}

it("lists every refusal that a route gives in the served OpenAPI document", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  await instance.setUp();

  const { paths } = await instance.read("GET", "/api/openapi.json", DocumentSchema);
  const cookie = instance.ownerCookie;

  const answers = await Promise.all(
    Object.entries(paths).flatMap(([path, methods]) =>
      Object.entries(methods).flatMap(([verb, { responses }]) =>
        Object.entries(CALLS).map(async ([call, { headers, signedIn }]): Promise<Refusal> => {
          const method = verb.toUpperCase();
          const { status } = await instance.app.request(path.replaceAll(/\{[^}]+\}/gu, "none"), {
            method,
            headers: signedIn ? { ...headers, cookie } : headers,
            ...(method === "GET" || !signedIn ? null : { body: "{" }),
          });

          return {
            operation: `${method} ${path}`,
            call,
            status,
            listed: Object.hasOwn(responses, String(status)),
          };
        }),
      ),
    ),
  );

  assert.deepEqual(
    answers.flatMap(({ operation, call, status, listed }) =>
      REFUSED.includes(status) && !listed
        ? [`${operation} answers ${String(status)} to ${call} and does not list it`]
        : [],
    ),
    [],
  );
  assert.deepEqual(
    REFUSED.filter((status) => !answers.some((answer) => answer.status === status)),
    [],
  );

  const oversized = answers.filter(
    ({ call, operation }) => call === "a body over the limit" && !operation.startsWith("GET "),
  );

  assert.deepEqual(
    oversized.flatMap(({ operation, status }) =>
      status === 413 ? [] : [`${operation} ${String(status)}`],
    ),
    REFUSED_BEFORE_THE_BODY,
  );
});
