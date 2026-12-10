import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import {
  OwnerKeyResponseSchema,
  ResetCodeWrittenResponseSchema,
  ResetKeyResponseSchema,
} from "../src/core/contract/access-wire.ts";
import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import { withCleanup } from "../src/core/kernel/failure-log.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { createAgentToken } from "./mcp-client.ts";
import { WRONG_KEY } from "./session-fixtures.ts";

const RESET_CODE = "r".repeat(32);
const MINUTE_MS = 60_000;
const CLOSE_FAILURE = { event: "test-instance-close-failed", fields: {} };

const refusalCode = (body: string) => ErrorResponseSchema.parse(JSON.parse(body)).code;

const reset = (instance: Instance, code: string, revokeTokens?: boolean) =>
  instance.fetch("/api/owner-key/reset", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ code, revokeTokens }),
  });

const withResetInstance = async (run: (instance: Instance, key: string) => Promise<void>) => {
  const instance = await Instance.start({ fresh: true, resetCode: RESET_CODE });

  await withCleanup(
    CLOSE_FAILURE,
    async () => run(instance, await instance.setUp()),
    () => instance.close(),
  );
};

const signIn = async (instance: Instance, key: string) =>
  (await instance.send("POST", "/api/login", { key })).status;

function activate(instance: Instance, key: string) {
  return instance.fetch("/api/owner-key/activate", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

async function issueResetKey(instance: Instance, revokeTokens?: boolean): Promise<string> {
  const response = await reset(instance, RESET_CODE, revokeTokens);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return OwnerKeyResponseSchema.parse(await response.json()).ownerKey;
}

async function resetKey(instance: Instance): Promise<string> {
  const key = await issueResetKey(instance);
  assert.equal((await activate(instance, key)).status, 204);
  return key;
}

describe("a one-use reset code replaces the owner key, ends old sessions and keeps agent tokens by default", () => {
  it("revokes every agent token when the owner selects revocation during reset", () =>
    withResetInstance(async (instance) => {
      const first = await createAgentToken(instance, "library reader", ["read"]);
      const second = await createAgentToken(instance, "reading companion", ["read"]);
      const key = await issueResetKey(instance, true);
      assert.equal((await instance.sendWithToken(first.value, "GET", "/api/items")).status, 200);
      assert.equal((await activate(instance, key)).status, 204);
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

  it("starts a fresh session when reset succeeds", () =>
    withResetInstance(async (instance) => {
      const key = await issueResetKey(instance);
      assert.equal((await activate(instance, key)).status, 204);
      const retry = await activate(instance, key);
      assert.equal(retry.status, 204);
      const [fresh] = retry.headers.getSetCookie();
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
      const nextKey = await issueResetKey(instance);
      assert.equal(await signIn(instance, nextKey), 403);
      assert.equal(await signIn(instance, key), 204);
      assert.equal((await activate(instance, nextKey)).status, 204);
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

    await withCleanup(
      CLOSE_FAILURE,
      async () => {
        const ownerKey = await instance.setUp();
        const refused = await reset(instance, RESET_CODE);

        assert.equal(refused.status, 503);
        assert.equal(refusalCode(await refused.text()), "reset-missing");
        assert.equal(await signIn(instance, ownerKey), 204);
      },
      () => instance.close(),
    );
  });
});

function controlledClock(t: TestContext) {
  let monotonic = performance.now();
  t.mock.method(performance, "now", () => monotonic);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });

  return (ms: number) => {
    monotonic += ms;
    t.mock.timers.tick(ms);
  };
}

function logCodeWriter(t: TestContext, instance: Instance) {
  const logged = t.mock.method(console, "log", () => {});

  return async (): Promise<string> => {
    const earlier = logged.mock.callCount();
    const response = await instance.fetch("/api/owner-key/reset-code", {
      method: "POST",
      headers: { origin: ORIGIN },
    });
    assert.equal(response.status, 200);
    assert.equal(ResetCodeWrittenResponseSchema.parse(await response.json()).written, true);
    const code = logged.mock.calls
      .slice(earlier)
      .map(
        (call) =>
          /^Owner reset code: (?<code>\S+) written /u.exec(String(call.arguments[0]))?.groups?.[
            "code"
          ],
      )
      .find((found) => found !== undefined);
    assert.ok(code !== undefined);
    return code;
  };
}

it("a log code starts a reset for 15 minutes, and its key activates for 10 minutes after the reset", async (t) => {
  const instance = await Instance.start({ fresh: true, resetCodeInLog: true });

  await withCleanup(
    CLOSE_FAILURE,
    async () => {
      await instance.setUp();
      const writeCode = logCodeWriter(t, instance);
      const moveClock = controlledClock(t);

      const expiredCode = await writeCode();
      moveClock(15 * MINUTE_MS);
      const late = await reset(instance, expiredCode);
      assert.equal(late.status, 403);
      assert.equal(refusalCode(await late.text()), "wrong-reset-code");

      const liveCode = await writeCode();
      moveClock(15 * MINUTE_MS - 1000);
      const accepted = await reset(instance, liveCode);
      assert.equal(accepted.status, 200);
      const answer = ResetKeyResponseSchema.parse(await accepted.json());
      assert.ok("activateWithinMs" in answer);
      assert.equal(answer.activateWithinMs, 600_000);
      moveClock(10 * MINUTE_MS - 1000);
      assert.equal((await activate(instance, answer.ownerKey)).status, 204);

      const prepared = await reset(instance, await writeCode());
      const { ownerKey: lateKey } = ResetKeyResponseSchema.parse(await prepared.json());
      moveClock(10 * MINUTE_MS);
      const refused = await activate(instance, lateKey);
      assert.equal(refused.status, 409);
      assert.equal(refusalCode(await refused.text()), "reset-expired");
      assert.equal(await signIn(instance, answer.ownerKey), 204);
      assert.equal(await signIn(instance, lateKey), 403);
    },
    async () => {
      t.mock.reset();
      await instance.close();
    },
  );
});
