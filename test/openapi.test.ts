import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { SCOPES } from "../src/core/contract/agent-token-contract.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { createApp } from "../src/http/app.ts";
import { Instance } from "./instance.ts";
import { makeToken } from "./token-budget-fixtures.ts";

const OperationSchema = z.object({
  description: z.string().optional(),
  responses: z.record(z.string(), z.object({ description: z.string() })),
});

const DocumentSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), OperationSchema)),
});

describe("the served OpenAPI document", () => {
  let instance: Instance;
  let operations: Array<{
    method: string;
    path: string;
    operation: z.infer<typeof OperationSchema>;
  }>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    const { paths } = await instance.read("GET", "/api/openapi.json", DocumentSchema);

    operations = Object.entries(paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([verb, operation]) => ({
        method: verb.toUpperCase(),
        path,
        operation,
      })),
    );
  });

  afterAll(() => instance.close());

  it("refuses every documented demo write before changing storage", async () => {
    const token = await makeToken(instance, null, "demo reader", SCOPES);
    const url = "https://alice:s3cret@example.com/post?token=abc";
    const saved = await instance.send("POST", "/api/items", {
      url,
      page: { title: "Public article", markdown: "Public article." },
    });
    assert.ok([200, 201].includes(saved.status), "owner saves the article");
    const { item } = z
      .object({ item: z.object({ id: z.number(), originalUrl: z.string() }) })
      .parse(JSON.parse(saved.body));
    assert.equal(item.originalUrl, "https://example.com/post?token=abc");
    await instance.settledItem(item.id);
    using db = new DatabaseSync(instance.databaseFile);
    db.prepare("UPDATE items SET original_url = ? WHERE id = ?").run(url, item.id);
    const app = createApp({
      ...instance.core,
      config: { ...instance.core.config, demoMode: true },
    });
    const files = () =>
      Promise.all(
        ["items/", "exports/", "restores/"].map((prefix) =>
          listedKeys(instance.core.files, prefix),
        ),
      );
    const version = db.prepare("PRAGMA data_version");
    const beforeWalk = version.get();
    const beforeFiles = await files();
    const publicGets = new Set([
      "/api/session",
      "/api/openapi.json",
      "/api/items",
      "/api/items/{id}",
      "/api/items/{id}/status",
      "/api/items/{id}/related-pick",
      "/api/highlights",
      "/api/log",
      "/api/proposals",
      "/api/proposals/{id}",
      "/api/topics",
      "/api/topics/{key}",
      "/api/files/items/{id}/{name}",
    ]);
    const concrete = (path: string) =>
      path.replaceAll("{id}", String(item.id)).replaceAll(/\{[^}]+\}/gu, "1");
    await Promise.all(
      [...publicGets].map(async (path) => {
        const response = await app.request(concrete(path));
        const optional = [
          "/api/files/items/{id}/{name}",
          "/api/topics/{key}",
          "/api/proposals/{id}",
        ].includes(path);
        assert.ok((optional ? [200, 400, 404] : [200]).includes(response.status), path);
        assert.equal(response.headers.get("cache-control"), "no-store", path);
        if (["/api/items", "/api/items/{id}", "/api/items/{id}/status"].includes(path)) {
          const body = await response.text();
          assert.ok(body.includes('"originalUrl":"https://example.com/post"'), path);
          assert.doesNotMatch(body, /s3cret|token=abc/u, path);
        }
      }),
    );
    const answer = await app.request("/api/openapi.json");

    assert.equal(answer.status, 200);

    const document = DocumentSchema.parse(await answer.json());
    const refused = new Set([
      "GET /api/settings/ai/openrouter/callback",
      "GET /api/ai-tasks/1",
      "GET /share",
      "POST /share",
      "GET /api/unknown",
      "POST /unknown",
    ]);
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      refused.add(method + " /mcp");
    }
    for (const path of [...Object.keys(document.paths), "/api/openapi.json"]) {
      refused.add("HEAD " + concrete(path));
      for (const verb of Object.keys(document.paths[path] ?? {})) {
        if (verb !== "get" || !publicGets.has(path)) {
          refused.add(verb.toUpperCase() + " " + concrete(path));
        }
      }
    }
    const credentials: ReadonlyArray<HeadersInit> = [
      {},
      { cookie: instance.ownerCookie },
      { authorization: "Bearer " + token.value },
    ];
    await Promise.all(
      [...refused].map(async (operation) => {
        const [method = "", path = ""] = operation.split(" ");
        await Promise.all(
          credentials.map(async (headers) => {
            const response = await app.request(path, { method, headers });
            assert.equal(response.status, 403, operation);
            if (method !== "HEAD") {
              assert.deepEqual(
                await response.json(),
                { error: "This Instance is a read-only demo" },
                operation,
              );
            }
          }),
        );
      }),
    );
    assert.deepEqual(version.get(), beforeWalk);
    assert.deepEqual(await files(), beforeFiles);
  });

  it("documents the refusals that every route with a JSON body shares", () => {
    const saving = operations.find(
      ({ method, path }) => method === "PUT" && path.endsWith("/note"),
    );

    assert.partialDeepStrictEqual(Object.keys(saving?.operation.responses ?? {}).toSorted(), [
      "200",
      "400",
      "401",
      "403",
      "404",
      "409",
      "413",
      "415",
    ]);
  });

  it("refuses a signed-out caller on every route but the public ones, and a token of every scope on every owner route", async () => {
    const publicRoutes = new Set([
      "GET /api/session",
      "POST /api/setup/code",
      "POST /api/setup",
      "POST /api/login",
      "POST /api/owner-key/activate",
      "POST /api/owner-key/reset",
    ]);
    const tokenRoutes = new Set([
      "GET /api/scopes",
      "GET /api/items",
      "GET /api/items/{id}/status",
      "GET /api/items/{id}",
      "GET /api/items/{id}/related-pick",
      "GET /api/highlights",
      "GET /api/imports/x-bookmarks-marker",
      "GET /api/imports/{name}",
      "GET /api/log",
      "GET /api/proposals",
      "GET /api/proposals/{id}",
      "GET /api/topics",
      "GET /api/topics/{key}",
      "GET /api/files/items/{id}/{name}",
      "GET /api/reddit-account",
      "POST /api/items",
      "POST /api/items/batch",
      "PUT /api/imports/x-bookmarks-marker",
      "PUT /api/bot/install",
      "POST /api/items/{id}/digest",
      "POST /api/topics/{key}/overview",
      "DELETE /api/items/{id}",
      "GET /api/ai-tasks/{id}",
      "POST /api/ai-tasks/{id}/intake",
      "POST /api/ai-tasks/{id}/result",
      "PUT /api/reddit-account",
      "DELETE /api/reddit-account",
    ]);
    const { value } = await makeToken(instance, null, "every scope", SCOPES);

    await Promise.all(
      operations.map(async ({ method, path }) => {
        const url = path.replaceAll(/\{[^}]+\}/gu, "1");
        const key = `${method} ${path}`;

        if (publicRoutes.has(key)) return;

        const signedOut = await instance.fetch(url, {
          method,
          headers: { origin: "http://localhost", "content-type": "application/json" },
        });

        assert.equal(signedOut.status, 401, key);

        if (tokenRoutes.has(key)) return;

        const refused = await instance.sendWithToken(value, method, url);

        assert.equal(refused.status, 403, key);
      }),
    );
  });
});
