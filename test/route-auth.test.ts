import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";

const OPEN_CALLS: ReadonlySet<string> = new Set([
  "GET /api/session",
  "POST /api/setup/code",
  "POST /api/setup",
  "POST /api/login",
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

const DocumentSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const METHODS = ["PUT", "PATCH", "DELETE", "POST"];

const PUBLIC_BODIES: ReadonlySet<string> = new Set(
  [...OPEN_CALLS].filter((call) => !call.includes("/api/ai-tasks/")),
);

const UNCACHED: ReadonlySet<string> = new Set([
  "/api/session",
  "/api/settings/look",
  "/api/shelf",
  "/api/export/{id}/download",
  "/api/files/items/{id}/{name}",
  "/api/settings/ai/openrouter/callback",
  "/api/ai-tasks/{id}",
]);

const addressOf = (path: string) => path.replaceAll(/\{[^}]+\}/gu, "1");

function untouchedBody() {
  let isRead = false;
  const body = new ReadableStream(
    {
      pull(controller) {
        isRead = true;
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );

  return { body, isRead: () => isRead };
}

describe("the callback route is credential-only and every other route stays closed", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  async function documented() {
    return DocumentSchema.parse(JSON.parse((await instance.send("GET", "/api/openapi.json")).body));
  }

  it("answers 401 with a Bearer challenge to every documented route that is not public and to the paths beside the task routes, and documents the result route once", async () => {
    const document = await documented();

    const calls = [
      ...Object.entries(document.paths).flatMap(([path, methods]) =>
        Object.keys(methods)
          .map((method) => [method.toUpperCase(), path] as const)
          .filter(([method, route]) => !OPEN_CALLS.has(`${method} ${route}`)),
      ),
      ...CALLBACK_NEIGHBOURS,
    ];

    const answers = await Promise.all(
      calls.map(async ([method, path]) => {
        const response = await instance.fetch(addressOf(path), {
          method,
          headers: { "content-type": "application/json" },
        });

        const dated = response.headers.has("threadsift-now");

        return [method, path, response.status, response.headers.get("www-authenticate"), dated];
      }),
    );

    assert.deepEqual(
      answers.filter(
        ([, , status, challenge, dated]) =>
          status !== 401 || challenge !== "Bearer" || dated !== true,
      ),
      [],
    );
    assert.deepEqual(Object.keys(document.paths["/api/ai-tasks/{id}/result"] ?? {}), ["post"]);
  });

  it("refuses a caller without a credential before it reads the body", async () => {
    const { paths } = await documented();
    const calls = Object.entries(paths).flatMap(([path, methods]) =>
      Object.keys(methods).flatMap((name) => {
        const method = name.toUpperCase();

        return method === "GET" || PUBLIC_BODIES.has(`${method} ${path}`) ? [] : [{ method, path }];
      }),
    );

    const answers = await Promise.all(
      calls.map(async ({ method, path }) => {
        const { body, isRead } = untouchedBody();
        const init = {
          method,
          headers: { "content-type": "application/json" },
          body,
          duplex: "half",
        } as const;
        const { status } = await instance.fetch(addressOf(path), init);

        return { method, path, status, read: isRead() };
      }),
    );

    assert.notEqual(answers.length, 0);
    assert.deepEqual(
      answers.filter(({ status, read }) => status !== 401 || read),
      [],
    );
  });

  it("refuses a method with the same cache header as the answer of the route", async () => {
    const { paths } = await documented();
    const readable = Object.entries(paths).flatMap(([path, methods]) => {
      const refused = METHODS.find((method) => !(method.toLowerCase() in methods));

      return "get" in methods && refused !== undefined ? [{ path, refused }] : [];
    });

    const answers = await Promise.all(
      readable.map(async ({ path, refused }) => {
        const answer = await instance.request(addressOf(path));
        const refusal = await instance.request(addressOf(path), { method: refused });

        await answer.body?.cancel();

        return {
          path,
          status: refusal.status,
          answer: answer.headers.get("cache-control"),
          refusal: refusal.headers.get("cache-control"),
        };
      }),
    );

    assert.notEqual(answers.length, 0);
    assert.deepEqual(
      answers.filter(
        ({ path, status, answer, refusal }) =>
          status !== 405 || answer !== refusal || (UNCACHED.has(path) && answer !== "no-store"),
      ),
      [],
    );
  });
});
