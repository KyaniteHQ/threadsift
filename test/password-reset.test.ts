import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OwnerKeyResponseSchema } from "../src/core/contract/access-wire.ts";
import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import { Instance, ORIGIN, SETUP_CODE } from "./instance.ts";
import { createAgentToken } from "./mcp-client.ts";

const RESET_CODE = "r".repeat(32);
const WRONG_KEY = "tso_" + "x".repeat(43);

const refusalCode = (body: string) => ErrorResponseSchema.parse(JSON.parse(body)).code;

const reset = (instance: Instance, code: string, revokeTokens?: boolean) =>
  instance.fetch("/api/owner-key/reset", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ code, revokeTokens }),
  });

const withResetInstance = async (run: (instance: Instance, key: string) => Promise<void>) => {
  const instance = await Instance.start({ fresh: true, resetCode: RESET_CODE });

  try {
    const { ownerKey } = await instance.read("POST", "/api/setup", OwnerKeyResponseSchema, {
      code: SETUP_CODE,
    });
    await run(instance, ownerKey);
  } finally {
    await instance.close();
  }
};

const signIn = async (instance: Instance, key: string) =>
  (await instance.send("POST", "/api/login", { key })).status;

async function resetKey(instance: Instance): Promise<string> {
  const response = await reset(instance, RESET_CODE);
  assert.equal(response.status, 200);
  return OwnerKeyResponseSchema.parse(await response.json()).ownerKey;
}

describe("a one-use reset code replaces the owner key, ends old sessions and keeps agent tokens by default", () => {
  it("revokes every agent token when the owner selects revocation during reset", () =>
    withResetInstance(async (instance) => {
      const first = await createAgentToken(instance, "library reader", ["read"]);
      const second = await createAgentToken(instance, "reading companion", ["read"]);
      assert.equal((await reset(instance, RESET_CODE, true)).status, 200);
      const replies = await Promise.all(
        [first, second].map((token) => instance.sendWithToken(token.value, "GET", "/api/items")),
      );
      assert.deepEqual(
        replies.map(({ status }) => status),
        [401, 401],
      );
    }));

  it("keeps agent tokens when a reset requesting revocation is refused", () =>
    withResetInstance(async (instance) => {
      const token = await createAgentToken(instance, "recovery reader", ["read"]);
      assert.equal((await reset(instance, "wrong", true)).status, 403);
      assert.equal((await instance.sendWithToken(token.value, "GET", "/api/items")).status, 200);
      await resetKey(instance);
      assert.equal((await reset(instance, RESET_CODE, true)).status, 409);
      assert.equal((await instance.sendWithToken(token.value, "GET", "/api/items")).status, 200);
    }));

  it("refuses a wrong reset code, leaves the session active, and keeps the real code usable", () =>
    withResetInstance(async (instance) => {
      const refused = await reset(instance, `${RESET_CODE}-wrong`);

      assert.equal(refused.status, 403);
      assert.equal(refusalCode(await refused.text()), "wrong-reset-code");
      assert.equal((await instance.send("GET", "/api/items")).status, 200);
      assert.equal(await signIn(instance, WRONG_KEY), 403);
      assert.equal(await signIn(instance, await resetKey(instance)), 204);
    }));

  it("starts a fresh session on reset after repeated refusals", () =>
    withResetInstance(async (instance) => {
      const wrong = await Promise.all(
        Array.from({ length: 10 }, () => instance.send("POST", "/api/login", { key: WRONG_KEY })),
      );
      assert.equal(wrong.filter(({ status }) => status === 403).length, 10);

      const response = await reset(instance, RESET_CODE);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const [fresh] = response.headers.getSetCookie();
      assert.notEqual(fresh, undefined);
      assert.equal(
        (await instance.fetch("/api/items", { headers: { cookie: fresh?.split(";")[0] ?? "" } }))
          .status,
        200,
      );
    }));

  it("ends the owner's session and keeps the agent token", () =>
    withResetInstance(async (instance) => {
      const token = await createAgentToken(instance, "survives the reset", ["read"]);
      const { ownerCookie } = instance;
      await resetKey(instance);

      const withOldSession = await instance.fetch("/api/items", {
        headers: { cookie: ownerCookie },
      });
      const withToken = await instance.sendWithToken(token.value, "GET", "/api/items");
      assert.equal(withOldSession.status, 401);
      assert.equal(withToken.status, 200);
    }));

  it("signs in with the new owner key only", () =>
    withResetInstance(async (instance, key) => {
      const nextKey = await resetKey(instance);
      const old = await instance.send("POST", "/api/login", { key });

      assert.equal(old.status, 403);
      assert.equal(refusalCode(old.body), "wrong-owner-key");
      assert.equal(await signIn(instance, nextKey), 204);
      assert.equal((await instance.send("GET", "/api/items")).status, 200);
    }));

  it("refuses reuse of the code with 409 reset-used and keeps the key it issued", () =>
    withResetInstance(async (instance) => {
      const key = await resetKey(instance);
      const again = await reset(instance, RESET_CODE);

      assert.equal(again.status, 409);
      assert.equal(refusalCode(await again.text()), "reset-used");
      assert.equal(await signIn(instance, key), 204);
    }));
});

describe("a reset requires a usable reset code", () => {
  it("answers 503 when the Instance has no reset code", async () => {
    const instance = await Instance.start({ fresh: true });

    try {
      const { ownerKey } = await instance.read("POST", "/api/setup", OwnerKeyResponseSchema, {
        code: SETUP_CODE,
      });
      const refused = await reset(instance, RESET_CODE);

      assert.equal(refused.status, 503);
      assert.equal(refusalCode(await refused.text()), "reset-missing");
      assert.equal(await signIn(instance, ownerKey), 204);
    } finally {
      await instance.close();
    }
  });

  it("refuses startup with a reset code below 32 characters", async () => {
    await assert.rejects(Instance.start({ fresh: true, resetCode: RESET_CODE.slice(1) }), {
      message: "OWNER_RESET_CODE must be at least 32 characters",
    });
  });
});
