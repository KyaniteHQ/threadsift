import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { SCOPES } from "../src/core/contract/agent-token-contract.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { whoOf } from "../src/http/access.ts";
import { createApp } from "../src/http/app.ts";
import { Instance } from "./instance.ts";
import { makeToken } from "./token-budget-fixtures.ts";

const OUTSIDE_DOCUMENT = new Set(["GET /api/openapi.json", "ALL /api/*"]);

const OperationSchema = z.object({
  description: z.string().optional(),
  responses: z.record(z.string(), z.object({ description: z.string() })),
});

const DocumentSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), OperationSchema)),
});

function routeKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path.replaceAll(/\/:([^/]+)/gu, "/{$1}")}`;
}

describe("the served OpenAPI document", () => {
  let instance: Instance;
  let operations: Array<{
    method: string;
    path: string;
    operation: z.infer<typeof OperationSchema>;
  }>;

  before(async () => {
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

  after(() => instance.close());

  it("lists exactly the mounted REST methods and paths", () => {
    const served = new Set(
      instance.routes
        .filter(({ path }) => path === "/api" || path.startsWith("/api/"))
        .map(({ method, path }) => routeKey(method, path))
        .filter((key) => !OUTSIDE_DOCUMENT.has(key)),
    );
    const documented = operations.map(({ method, path }) => `${method} ${path}`);

    assert.ok(served.size > 0, "the Instance mounts REST routes");
    assert.deepEqual([...served].toSorted(), documented.toSorted());
  });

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
    const document = DocumentSchema.parse(await (await app.request("/api/openapi.json")).json());
    for (const [path, methods] of Object.entries(document.paths)) {
      for (const [verb, operation] of Object.entries(methods)) {
        if (verb === "get" && publicGets.has(path)) {
          assert.match(operation.description ?? "", /Anyone can read/u, path);
          assert.equal(Object.hasOwn(operation.responses, "401"), false, path);
        } else {
          assert.deepEqual(Object.keys(operation.responses), ["403"], verb + " " + path);
        }
      }
    }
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

  it("documents the refusals and required access of each protected operation", async () => {
    const tokens = new Map(
      await Promise.all(
        ["owner", ...SCOPES].map(async (excluded) => {
          const scopes = SCOPES.filter((scope) => scope !== excluded);
          const { value } = await makeToken(instance, null, excluded, scopes);

          return [excluded, value] as const;
        }),
      ),
    );

    const gates = new Map(
      instance.routes.flatMap(({ method, path, handler }) => {
        const who = whoOf(handler);

        return who === undefined ? [] : [[routeKey(method, path), who] as const];
      }),
    );

    await Promise.all(
      operations.map(async ({ method, path, operation }) => {
        const url = path.replaceAll(/\{[^}]+\}/gu, "1");
        const key = `${method} ${path}`;
        const signedOut = await instance.fetch(url, {
          method,
          headers: { origin: "http://localhost", "content-type": "application/json" },
        });

        const gate = gates.get(key);

        if (gate === "anyone" && signedOut.status !== 401) return;

        assert.equal(signedOut.status, 401, key);

        for (const status of ["401", "403"]) {
          assert.ok(Object.hasOwn(operation.responses, status), `${key} must document ${status}`);
        }

        if (gate === "callback") return;

        const mentions = Array.from(
          (operation.description ?? "").matchAll(
            /Only the owner's session\b|An agent token needs the `([^`]+)` scope\b/gu,
          ),
          (match) => match[1] ?? "owner",
        );

        assert.deepEqual(mentions, [gate], `${key} must name its access rule once`);
        const token = tokens.get(mentions[0] ?? "");

        assert.ok(token !== undefined, `${key} must name the owner or a known scope`);
        const refused = await instance.sendWithToken(token, method, url);

        assert.equal(refused.status, 403, key);
      }),
    );
  });

  const refusalOf = (key: string) =>
    operations.find(({ method, path }) => `${method} ${path}` === key)?.operation.responses["412"]
      ?.description ?? "";

  it("says in the 412 of a write to an Item where that request names the library", () => {
    const progress = refusalOf("PUT /api/items/{id}/reading-progress");
    const mark = refusalOf("PUT /api/items/{id}/read");

    assert.match(progress, /in `database` of its body/u);
    assert.doesNotMatch(progress, /threadsift-database/u);
    assert.match(mark, /in `threadsift-database`/u);
    assert.doesNotMatch(mark, /of its body/u);
  });
});
