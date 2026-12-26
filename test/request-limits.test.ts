import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { isStored } from "./guarded-delete-fixtures.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { callBoth, connectBoth, createAgentToken } from "./mcp-client.ts";
import { redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";
import { storedItem } from "./reading-fixtures.ts";

const BODY_BYTES = 64 * 1024;
const PAGE_BYTES = 1_000_000;
const SEARCH_CHARACTERS = 200;

const RefusalSchema = z.object({ code: z.string().optional() });

const headersOf = ({ headers }: Response) => [
  headers.get("cache-control"),
  headers.get("content-security-policy"),
  headers.get("x-content-type-options"),
];

describe("the limits and refusals of the HTTP API", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const login = (bytes: number) =>
    instance.request("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "" }).padEnd(bytes),
    });

  const search = async (length: number) =>
    (await instance.send("GET", `/api/items?q=${"a".repeat(length)}`)).status;

  it("takes a body of exactly 64 KB and refuses one more byte", async () => {
    assert.notEqual((await login(BODY_BYTES)).status, 413);
    assert.equal((await login(BODY_BYTES + 1)).status, 413);
  });

  it("takes a captured page of exactly 1 MB, counted in bytes, and refuses one more", async () => {
    const save = async (letter: string, count: number, slug: string) => {
      const answer = await instance.send("POST", "/api/items", {
        url: `https://example.com/${slug}`,
        page: { markdown: letter.repeat(count), title: "" },
      });

      return [answer.status, RefusalSchema.parse(JSON.parse(answer.body)).code];
    };
    const around = JSON.stringify({ markdown: "", title: "" }).length;
    const free = PAGE_BYTES - around;
    const before = instance.database.rowCount("items");

    assert.deepEqual(await save("a", free, "whole"), [201, undefined]);
    assert.deepEqual(await save("a", free + 1, "over"), [413, "too-large"]);
    assert.deepEqual(await save("ş", free / 2 + 1, "letters"), [413, "too-large"]);
    assert.equal(instance.database.rowCount("items"), before + 1);
  });

  it("saves nothing for a fill of a thread that no Item waits for", async () => {
    const saved = await instance.send("POST", "/api/items", {
      url: redditAddressOf("fill1"),
      content: threadOf("fill1"),
      fill: true,
    });

    assert.equal(saved.status, 409);
    assert.equal(RefusalSchema.parse(JSON.parse(saved.body)).code, "not-waiting");
    assert.equal(instance.database.rowCount("threads"), 0);
  });

  it("searches for 200 characters and refuses one more", async () => {
    assert.deepEqual(
      [await search(SEARCH_CHARACTERS), await search(SEARCH_CHARACTERS + 1)],
      [200, 400],
    );
  });

  it("offers no next page when the last page is exactly full", async () => {
    const { db } = instance.core;
    const pageOf = async () =>
      z
        .object({ items: z.array(z.unknown()), next: z.string().nullable() })
        .parse(JSON.parse((await instance.send("GET", "/api/items")).body));

    while (instance.database.rowCount("items") < 50) {
      await storedItem(db);
    }

    const full = await pageOf();

    assert.deepEqual([full.items.length, full.next], [50, null]);
    await storedItem(db);
    assert.notEqual((await pageOf()).next, null);
  });

  it("refuses an owner delete that names no library, and one that names another", async () => {
    const id = await storedItem(instance.core.db);
    const deleted = async (library: Readonly<Record<string, string>>) => {
      const answer = await instance.fetch(`/api/items/${String(id)}`, {
        method: "DELETE",
        headers: { origin: ORIGIN, cookie: instance.ownerCookie, ...library },
      });

      return answer.status;
    };

    assert.equal(await deleted({}), 412);
    assert.equal(await deleted({ [DATABASE_HEADER]: "another" }), 412);
    assert.equal(await isStored(instance.core.db, id), true);
    assert.equal(await deleted({ [DATABASE_HEADER]: instance.database.libraryName() }), 204);
  });

  it("answers 405 with the allowed methods to a wrong method, and 404 to an unknown address", async () => {
    const wrong = await instance.request("/api/items", { method: "PATCH" });

    assert.equal(wrong.status, 405);
    assert.deepEqual(wrong.headers.get("allow")?.split(", ").toSorted(), ["GET", "HEAD", "POST"]);
    assert.equal((await instance.request("/api/nothing", { method: "PATCH" })).status, 404);
  });

  it("answers the bare address of the files with the headers of a file", async () => {
    const [root, missing] = await Promise.all([
      instance.request("/api/files"),
      instance.request("/api/files/items/1/none.png"),
    ]);
    assert.deepEqual([root.status, missing.status], [404, 404]);
    assert.deepEqual(headersOf(root), headersOf(missing));
    assert.notEqual(root.headers.get("cache-control"), null);
  });

  it("answers a tool that found nothing with an error that says so", async () => {
    const agents = await connectBoth(instance, await createAgentToken(instance, "limits"));

    try {
      const refusal = { isError: true, content: [{ type: "text", text: "Not found" }] };
      const answers = await callBoth(agents, "read", { id: 999_999 });

      assert.partialDeepStrictEqual(answers, [refusal, refusal]);
    } finally {
      await agents.legacy.close();
      await agents.modern.close();
    }
  });
});
