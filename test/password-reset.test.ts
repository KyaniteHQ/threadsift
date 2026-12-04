import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance, ORIGIN, PASSWORD } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { createAgentToken } from "./mcp-client.ts";

const RESET_CODE = "a-reset-code-of-at-least-thirty-two-characters";

const SHORT_RESET_CODE = "a-reset-code-below-thirty-two";

const NEW_PASSWORD = "a new owner password of fifteen or more";

const LOCK_AFTER = 10;

const WRONG_PASSWORD = "not the password of the owner";

const refusalCode = (body: string) => ErrorResponseSchema.parse(JSON.parse(body)).code;

const reset = (instance: Instance, code: string, password = NEW_PASSWORD, revokeTokens?: boolean) =>
  instance.fetch("/api/password/reset", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ code, password, revokeTokens }),
  });

const wrongResets = (instance: Instance, count: number) =>
  Promise.all(Array.from({ length: count }, () => reset(instance, "wrong")));

const withResetInstance = async (run: (instance: Instance) => Promise<void>) => {
  const instance = await Instance.start({ resetCode: RESET_CODE });

  try {
    await instance.setUp();
    await run(instance);
  } finally {
    await instance.close();
  }
};

const signIn = async (instance: Instance, password: string) =>
  (await instance.send("POST", "/api/login", { password })).status;

const withResetDone = (
  run: (
    instance: Instance,
    done: Readonly<{ token: { readonly value: string }; ownerCookie: string }>,
  ) => Promise<void>,
) =>
  withResetInstance(async (instance) => {
    const token = await createAgentToken(instance, "survives the reset", ["read"]);
    const { ownerCookie } = instance;

    assert.equal((await reset(instance, RESET_CODE)).status, 204);
    await run(instance, { token, ownerCookie });
  });

describe("a lost password is reset with the one-use code the server holds, and the reset ends every session and keeps agent tokens by default", () => {
  it("revokes every agent token when the owner selects revocation during reset", () =>
    withResetInstance(async (instance) => {
      const first = await createAgentToken(instance, "library reader", ["read"]);
      const second = await createAgentToken(instance, "reading companion", ["read"]);
      assert.equal((await reset(instance, RESET_CODE, NEW_PASSWORD, true)).status, 204);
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
      assert.equal((await reset(instance, "wrong", NEW_PASSWORD, true)).status, 403);
      assert.equal((await instance.sendWithToken(token.value, "GET", "/api/items")).status, 200);
      assert.equal((await reset(instance, RESET_CODE)).status, 204);
      assert.equal((await reset(instance, RESET_CODE, PASSWORD, true)).status, 409);
      assert.equal((await instance.sendWithToken(token.value, "GET", "/api/items")).status, 200);
    }));

  it("refuses a wrong reset code with 403 wrong-reset-code, leaves the password and the session as they were, and keeps the real code usable", () =>
    withResetInstance(async (instance) => {
      const refused = await reset(instance, `${RESET_CODE}-wrong`);

      assert.equal(refused.status, 403);
      assert.equal(refusalCode(await refused.text()), "wrong-reset-code");
      assert.equal((await instance.send("GET", "/api/items")).status, 200);
      assert.equal(await signIn(instance, NEW_PASSWORD), 403);
      assert.equal((await reset(instance, RESET_CODE)).status, 204);
      assert.equal(await signIn(instance, NEW_PASSWORD), 204);
    }));

  it("clears the sign-in lock the wrong tries had built, so the new password signs in at once, and starts no session", () =>
    withResetInstance(async (instance) => {
      const wrong = await Promise.all(
        Array.from({ length: LOCK_AFTER }, () =>
          instance.send("POST", "/api/login", { password: WRONG_PASSWORD }),
        ),
      );

      assert.equal(wrong.filter(({ status }) => status === 403).length, LOCK_AFTER);

      const locked = await instance.send("POST", "/api/login", { password: PASSWORD });

      assert.equal(locked.status, 429);
      assert.equal(refusalCode(locked.body), "locked");

      const reply = await reset(instance, RESET_CODE);

      assert.equal(reply.status, 204);
      assert.deepEqual(reply.headers.getSetCookie(), []);
      assert.equal(await signIn(instance, NEW_PASSWORD), 204);
    }));

  it("ends the owner's session and keeps the agent token", () =>
    withResetDone(async (instance, { token, ownerCookie }) => {
      const withOldSession = await instance.fetch("/api/items", {
        headers: { cookie: ownerCookie },
      });
      const withToken = await instance.sendWithToken(token.value, "GET", "/api/items");

      assert.equal(withOldSession.status, 401);
      assert.equal(withToken.status, 200);
    }));

  it("signs in with the new password only", () =>
    withResetDone(async (instance) => {
      const old = await instance.send("POST", "/api/login", { password: PASSWORD });

      assert.equal(old.status, 403);
      assert.equal(refusalCode(old.body), "wrong-password");
      assert.equal(await signIn(instance, NEW_PASSWORD), 204);
      assert.equal((await instance.send("GET", "/api/items")).status, 200);
    }));

  it("refuses the same code a second time with 409 reset-used and keeps the password it set", () =>
    withResetDone(async (instance) => {
      const again = await reset(instance, RESET_CODE, PASSWORD);

      assert.equal(again.status, 409);
      assert.equal(refusalCode(await again.text()), "reset-used");
      assert.equal(await signIn(instance, NEW_PASSWORD), 204);
    }));
});

describe("a reset answers 503 while the server holds no usable reset code", () => {
  const cases = [
    { name: "no reset code", resetCode: undefined, code: "reset-missing" },
    { name: "a reset code below 32 characters", resetCode: SHORT_RESET_CODE, code: "reset-short" },
  ] as const;

  for (const { name, resetCode, code } of cases) {
    it(`refuses with ${code} when the server holds ${name}, even for the code it holds`, async () => {
      const instance = await Instance.start({ resetCode });

      try {
        await instance.setUp();

        const refused = await reset(instance, resetCode ?? RESET_CODE);

        assert.equal(refused.status, 503);
        assert.equal(refusalCode(await refused.text()), code);
        assert.equal(
          (await instance.send("POST", "/api/login", { password: PASSWORD })).status,
          204,
        );
      } finally {
        await instance.close();
      }
    });
  }
});

describe("the Instance counts attempts before checking the password or code", () => {
  it("checks exactly ten parallel wrong reset codes and refuses the rest with 429", (t) =>
    withResetInstance(async (instance) => {
      const checks = t.mock.method(instance.core.crypto, "equal");
      const now = Date.now();
      const responses = await atClock(
        () => now,
        () => wrongResets(instance, 16),
      );
      assert.equal(checks.mock.callCount(), 10);
      assert.equal(responses.filter(({ status }) => status === 403).length, 10);
      assert.equal(responses.filter(({ status }) => status === 429).length, 6);
    }));

  it("locks reset for one minute, doubles each expired lock and stays at one hour", () =>
    withResetInstance(async (instance) => {
      let now = Date.now();
      await atClock(
        () => now,
        async () => {
          await wrongResets(instance, LOCK_AFTER - 1);

          await inOrder([60, 120, 240, 480, 960, 1920, 3600, 3600], async (seconds) => {
            assert.equal((await reset(instance, "wrong")).status, 403);
            const deadline = now + seconds * 1000;
            now = deadline - 1;
            assert.equal((await reset(instance, "wrong")).status, 429);
            now = deadline;
          });
          assert.equal((await reset(instance, "wrong")).status, 403);
        },
      );
    }));

  it("sends the remaining lock time rounded up to whole seconds in Retry-After", () =>
    withResetInstance(async (instance) => {
      let now = Date.now();
      await atClock(
        () => now,
        async () => {
          await wrongResets(instance, LOCK_AFTER);
          now += 42_500;
          const locked = await reset(instance, "wrong");

          assert.equal(locked.status, 429);
          assert.equal(locked.headers.get("Retry-After"), "18");
        },
      );
    }));

  it("clears the sign-in count only when the successful password check is the latest attempt", (t) =>
    withResetInstance(async (instance) => {
      const { crypto } = instance.core;
      const derive = crypto.scrypt;
      const checkThenCountAnotherAttempt: typeof derive = async (...args) => {
        const key = await derive(...args);
        assert.equal(await signIn(instance, WRONG_PASSWORD), 403);
        return key;
      };
      t.mock.method(crypto, "scrypt", checkThenCountAnotherAttempt, { times: 1 });

      assert.equal(await signIn(instance, PASSWORD), 204);
      assert.equal(instance.database.rowCount("throttles", "kind = 'login' and failures = 2"), 1);
      assert.equal(await signIn(instance, PASSWORD), 204);
      assert.equal(instance.database.rowCount("throttles", "kind = 'login'"), 0);
    }));
});
