import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { servedDocument } from "../src/http/served-document.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const OPEN_CALLS: ReadonlySet<string> = new Set([
  "GET /api/session",
  "POST /api/setup",
  "POST /api/login",
  "POST /api/login/passkey",
  "POST /api/login/passkey/challenge",
  "POST /api/owner-key/reset",
  "POST /api/owner-key/activate",
  "GET /api/ai-tasks/{id}",
  "POST /api/ai-tasks/{id}/result",
  "POST /api/ai-tasks/{id}/intake",
]);

const CALLBACK_NEIGHBOURS: ReadonlyArray<readonly [string, string]> = [
  ["GET", "/api/ai-tasks/1/result"],
  ["POST", "/api/ai-tasks/1/result/more"],
  ["POST", "/api/ai-tasks/1"],
  ["POST", "/api/ai-tasks//result"],
  ["HEAD", "/api/ai-tasks/1"],
  ["HEAD", "/api/ai-tasks/1/result"],
];

const NO_TOKEN = [null, "", "Basic abc", "Bearer", "Bearer ", "Bearer a b", "bearer", "a"] as const;

describe("the callback route is credential-only and every other route stays closed", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("answers 401 with a Bearer challenge to every documented route that is not public and to the paths beside the task routes, whatever stands where a token belongs, and documents the result route once", async () => {
    const document = z
      .object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) })
      .parse(JSON.parse(servedDocument(instance.app, false, "/api/")));

    const calls = [
      ...Object.entries(document.paths).flatMap(([path, methods]) =>
        Object.keys(methods)
          .map((method) => [method.toUpperCase(), path] as const)
          .filter(([method, route]) => !OPEN_CALLS.has(`${method} ${route}`)),
      ),
      ...CALLBACK_NEIGHBOURS,
    ];

    const answers = await Promise.all(
      calls.flatMap(([method, path]) =>
        NO_TOKEN.map(async (authorization) => {
          const response = await instance.fetch(path.replaceAll(/\{[^}]+\}/gu, "1"), {
            method,
            headers: {
              "content-type": "application/json",
              ...(authorization === null ? null : { authorization }),
            },
          });

          const dated = response.headers.has("threadsift-now");

          return [
            method,
            path,
            authorization,
            response.status,
            response.headers.get("www-authenticate"),
            dated,
          ];
        }),
      ),
    );

    assert.deepEqual(
      answers.filter(
        ([, , , status, challenge, dated]) =>
          status !== 401 || challenge !== "Bearer" || dated !== true,
      ),
      [],
    );
    assert.deepEqual(Object.keys(document.paths["/api/ai-tasks/{id}/result"] ?? {}), ["post"]);
  });
});
