import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { OwnerKeyResponseSchema, SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import { Instance, SETUP_CODE } from "./instance.ts";
import { WRONG_KEY, databaseNameOf } from "./session-fixtures.ts";

const WRONG_SETUP_CODE = "a-wrong-setup-code";

describe("the owner takes a new Instance from first run to a signed-in session with the setup code", () => {
  let instance: Instance;
  let database: string;
  let key: string;

  beforeAll(async () => {
    instance = await Instance.start({ fresh: true });
  });

  afterAll(() => instance.close());

  const sessionState = async () =>
    (await instance.read("GET", "/api/session", SessionStateSchema)).state;

  it("asks for setup while no owner exists and refuses the library", async () => {
    assert.deepEqual(await instance.read("GET", "/api/session", SessionStateSchema), {
      state: "setup",
      code: "set",
    });
    assert.equal((await instance.send("GET", "/api/v1/items")).status, 401);
  });

  it("refuses a wrong setup code and creates no owner", async () => {
    const refused = await instance.send("POST", "/api/setup", {
      code: WRONG_SETUP_CODE,
    });

    assert.equal(refused.status, 403);
    assert.equal(ErrorResponseSchema.parse(JSON.parse(refused.body)).code, "wrong-setup-code");
    assert.equal(await sessionState(), "setup");
  });

  it("keeps setup open until the latest owner key is activated", async () => {
    const first = await instance.send("POST", "/api/setup", { code: SETUP_CODE });
    assert.equal(first.status, 200);
    const superseded = OwnerKeyResponseSchema.parse(JSON.parse(first.body)).ownerKey;
    assert.equal(await sessionState(), "setup");
    assert.equal((await instance.send("POST", "/api/login", { key: superseded })).status, 403);

    key = (await instance.read("POST", "/api/setup", OwnerKeyResponseSchema, { code: SETUP_CODE }))
      .ownerKey;
    const refused = await instance.send("POST", "/api/owner-key/activate", { key: superseded });
    assert.equal(refused.status, 409);
    assert.equal((await instance.send("POST", "/api/owner-key/activate", { key })).status, 204);
    assert.equal(await sessionState(), "signed-in");
    assert.equal((await instance.send("GET", "/api/v1/items")).status, 200);

    database = await databaseNameOf(instance);

    assert.match(database, /^[0-9a-f]{32}$/u);
  });

  it("takes no second owner once one exists", async () => {
    const second = await instance.send("POST", "/api/setup", {
      code: SETUP_CODE,
    });

    assert.equal(second.status, 409);
  });

  it("signs out and refuses the library again, to a Basic header with a Bearer challenge", async () => {
    assert.equal((await instance.send("POST", "/api/logout")).status, 204);
    assert.equal(await sessionState(), "signed-out");
    assert.equal((await instance.send("GET", "/api/v1/items")).status, 401);

    const basic = await instance.fetch("/api/v1/items", {
      headers: { authorization: "Basic abc" },
    });

    assert.equal(basic.status, 401);
    assert.equal(basic.headers.get("www-authenticate"), "Bearer");
  });

  it("refuses a wrong owner key and stays signed out", async () => {
    const refused = await instance.send("POST", "/api/login", { key: WRONG_KEY });

    assert.equal(refused.status, 403);
    assert.equal(ErrorResponseSchema.parse(JSON.parse(refused.body)).code, "wrong-owner-key");
    assert.equal(await sessionState(), "signed-out");
  });

  it("signs in again with the right owner key, to the database of the same name", async () => {
    assert.equal((await instance.send("POST", "/api/login", { key: ` ${key} ` })).status, 204);
    assert.equal(await databaseNameOf(instance), database);
    assert.equal((await instance.send("GET", "/api/v1/items")).status, 200);
  });
});
