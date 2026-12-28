import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { Instance } from "./instance.ts";
import { bearer, createAgentToken } from "./mcp-client.ts";

const NEIGHBOUR = "http://localhost:8080";

describe("what a request may do", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("is nothing for a form that a page on another port of the same host sends with the owner's session", async () => {
    const sent = await instance.fetch("/api/logout/all", {
      method: "POST",
      headers: {
        origin: NEIGHBOUR,
        cookie: instance.ownerCookie,
        "content-type": "application/x-www-form-urlencoded",
      },
    });

    assert.equal(sent.status, 403);
    assert.equal(
      (await instance.read("GET", "/api/session", SessionStateSchema)).state,
      "signed-in",
    );
  });

  it("follows the agent token and not the owner's session when a request carries both", async () => {
    const reader = await createAgentToken(instance, "reader", ["read"]);
    const revoked = await createAgentToken(instance, "revoked");
    const statusWith = async (token: typeof reader) => {
      const answer = await instance.request("/api/items", {
        method: "POST",
        headers: { ...bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ url: "https://example.com/both" }),
      });

      return answer.status;
    };

    assert.equal((await instance.send("DELETE", `/api/tokens/${String(revoked.id)}`)).status, 204);
    assert.deepEqual([await statusWith(reader), await statusWith(revoked)], [403, 401]);
    assert.equal(instance.database.rowCount("items"), 0);
  });

  it("is refused with 400 for a damaged cursor, which is not read as the first page", async () => {
    const paths = ["items", "highlights", "log", "proposals"];
    const statuses = await Promise.all(
      paths.map(async (path) => {
        const { status } = await instance.send("GET", `/api/${path}?cursor=damaged`);

        return [path, status];
      }),
    );

    assert.deepEqual(
      statuses,
      paths.map((path) => [path, 400]),
    );
  });
});
