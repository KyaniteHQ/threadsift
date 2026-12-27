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
} as const;

const REFUSED = new Set([400, 401, 403, 413, 415]);

it("lists every refusal that a route gives in the served OpenAPI document", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  await instance.setUp();

  const { paths } = await instance.read("GET", "/api/openapi.json", DocumentSchema);
  const cookie = instance.ownerCookie;

  const answered = await Promise.all(
    Object.entries(paths).flatMap(([path, methods]) =>
      Object.entries(methods).flatMap(([verb, { responses }]) =>
        Object.entries(CALLS).map(async ([call, { headers, signedIn }]) => {
          const method = verb.toUpperCase();
          const { status } = await instance.app.request(path.replaceAll(/\{[^}]+\}/gu, "none"), {
            method,
            headers: signedIn ? { ...headers, cookie } : headers,
            ...(method === "GET" || !signedIn ? null : { body: "{" }),
          });

          return REFUSED.has(status) && !Object.hasOwn(responses, String(status))
            ? [`${method} ${path} answers ${String(status)} to ${call} and does not list it`]
            : [];
        }),
      ),
    ),
  );

  assert.deepEqual(answered.flat(), []);
});
