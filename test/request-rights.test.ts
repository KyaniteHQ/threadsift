import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";

const NEIGHBOUR = "http://localhost:8080";

describe("what a request may do", () => {
  let instance: Instance;
  let ownerKey: string;

  beforeAll(async () => {
    instance = await Instance.start();
    ownerKey = await instance.setUp();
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

  it("follows the bearer value and not the owner's session when a request carries both", async () => {
    const reader = await createAgentToken(instance, "reader", { scopes: ["read"] });
    const revoked = await createAgentToken(instance, "revoked");
    const statusWith = async (value: string) => {
      const answer = await instance.request("/api/items", {
        method: "POST",
        headers: { authorization: `Bearer ${value}`, "content-type": "application/json" },
        body: JSON.stringify({ url: "https://example.com/both" }),
      });

      return answer.status;
    };

    assert.equal((await instance.send("DELETE", `/api/tokens/${String(revoked.id)}`)).status, 204);
    assert.deepEqual([await statusWith(reader.value), await statusWith(revoked.value)], [403, 401]);
    assert.deepEqual([await statusWith("tsa_unknown"), await statusWith(ownerKey)], [401, 401]);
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
