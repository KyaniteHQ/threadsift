import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { SEALED_AS } from "../src/core/kernel/sealed-secret.ts";
import type { Instance } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { createAgentToken } from "./mcp-client.ts";
import {
  PATH,
  accountInstance,
  SESSION,
  account,
  connect,
  verified,
  view,
} from "./reddit-account-fixtures.ts";

describe("the Reddit account settings are reached only by the signed-in owner", () => {
  let instance: Instance;
  let token = "";

  beforeAll(async () => {
    instance = await accountInstance();
    ({ value: token } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: "reddit-account-access",
      scopes: ["read", "reddit"],
    }));
  });

  afterAll(() => instance.close());

  const calls = [
    ["GET", PATH],
    ["PUT", PATH],
    ["DELETE", PATH],
    ["POST", `${PATH}/verify`],
  ] as const;

  it("answers 403 to an agent token on all four routes", async () => {
    const statuses = await Promise.all(
      calls.map(
        async ([method, path]) => (await instance.sendWithToken(token, method, path)).status,
      ),
    );

    assert.deepEqual(statuses, [403, 403, 403, 403]);
  });

  it("answers 401 to a signed-out call on all four routes", async () => {
    const statuses = await Promise.all(
      calls.map(async ([method, path]) => (await instance.fetch(path, { method })).status),
    );

    assert.deepEqual(statuses, [401, 401, 401, 401]);
  });
});

const CONNECTED = { state: "connected", readPath: "account", secretReady: true };

describe("the owner connects and disconnects a Reddit account", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await accountInstance();
  });

  afterAll(() => instance.close());

  it("reads none before anything is saved, and verify says not-configured", async () => {
    assert.deepEqual(await view(instance), { state: "none", readPath: "archive" });
    assert.equal(await verified(instance), "not-configured");
  });

  const storesSession = async (session: string, expected: string) => {
    const saved = await instance.send("PUT", PATH, { session });
    assert.equal(saved.status, 200);
    assert.deepEqual(JSON.parse(saved.body), CONNECTED);
    const [row, ...rest] = account(instance);
    assert.equal(rest.length, 0);
    assert.ok(row);
    assert.equal(row.state, "connected");
    assert.match(row.sealed_session, /^v2\./u);
    assert.ok(!row.sealed_session.includes(expected));
    assert.ok(
      (await instance.core.secrets?.open(row.sealed_session, SEALED_AS.redditSession)) === expected,
    );
  };

  it("stores a value sealed, with or without the cookie name in front, and says connected", async () => {
    const replacement = "replacement-session";
    await storesSession(SESSION, SESSION);
    await storesSession(`reddit_session=${replacement}`, replacement);
  });

  it("keeps the saved session out of the PUT and GET response bodies", async () => {
    const saved = await instance.send("PUT", PATH, { session: SESSION });
    const read = await instance.send("GET", PATH);
    for (const answer of [saved, read]) {
      assert.equal(answer.status, 200);
      assert.ok(!answer.body.includes(SESSION.slice(0, 20)));
    }
  });
});

const TOKEN_PATH = "/api/reddit-account";

type Caller = (method: string, path: string, body: Json) => Promise<Answer>;

async function statusesOf(call: Caller): Promise<ReadonlyArray<number>> {
  const read = await call("GET", TOKEN_PATH, null);
  const write = await call("PUT", TOKEN_PATH, { session: SESSION });
  const remove = await call("DELETE", TOKEN_PATH, null);

  return [read.status, write.status, remove.status];
}

const withToken =
  (instance: Instance, value: string): Caller =>
  (method, path, body) =>
    instance.sendWithToken(value, method, path, body);

describe("an agent token reaches the Reddit account only through the reddit scope", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await accountInstance();
  });

  afterAll(() => instance.close());

  it("lets a token with read and reddit read, write and remove, and the owner session do the same", async () => {
    const { value } = await createAgentToken(instance, "extension", ["read", "reddit"]);

    assert.deepEqual(await statusesOf(withToken(instance, value)), [200, 200, 200]);
    assert.deepEqual(account(instance), []);

    const owner = await statusesOf((method, path, body) => instance.send(method, path, body));

    assert.deepEqual(owner, [200, 200, 200]);
  });

  it("answers 403 to PUT and DELETE for a token without reddit, keeps the saved row, and still answers GET", async () => {
    await connect(instance, SESSION);

    const saved = account(instance);
    const defaults = await createAgentToken(instance, "default scopes");
    const writer = await createAgentToken(instance, "wide", ["read", "add", "digest", "delete"]);

    assert.deepEqual(await statusesOf(withToken(instance, defaults.value)), [200, 403, 403]);
    assert.deepEqual(await statusesOf(withToken(instance, writer.value)), [200, 403, 403]);
    assert.deepEqual(account(instance), saved);
  });

  it("answers 403 to GET for a token that holds reddit without read, and still lets it write and remove", async () => {
    const { value } = await createAgentToken(instance, "write only", ["reddit"]);

    assert.deepEqual(await statusesOf(withToken(instance, value)), [403, 200, 200]);
  });

  it("answers a token's PUT, GET and DELETE exactly as the owner's settings routes do, and returns no session", async () => {
    const { value } = await createAgentToken(instance, "same answers", ["read", "reddit"]);

    const viaToken = await instance.sendWithToken(value, "PUT", TOKEN_PATH, { session: SESSION });
    const viaOwner = await instance.send("PUT", PATH, { session: SESSION });

    assert.equal(viaToken.status, viaOwner.status);
    assert.deepEqual(JSON.parse(viaToken.body), CONNECTED);
    assert.deepEqual(JSON.parse(viaOwner.body), CONNECTED);

    const read = await instance.sendWithToken(value, "GET", TOKEN_PATH);

    assert.deepEqual(JSON.parse(read.body), CONNECTED);

    const removed = await instance.sendWithToken(value, "DELETE", TOKEN_PATH);

    assert.deepEqual(JSON.parse(removed.body), {
      state: "none",
      readPath: "archive",
      secretReady: true,
    });
    assert.deepEqual(account(instance), []);

    const bodies = [viaToken.body, read.body, removed.body];

    assert.ok(bodies.every((body) => !body.includes(SESSION.slice(0, 20))));
  });
});
