import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OwnerKeyResponseSchema, SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { digestOf } from "../src/core/contract/encoding.ts";
import {
  ConnectStartResponseSchema,
  returnAddress,
} from "../src/core/contract/openrouter-contract.ts";
import { withCleanup } from "../src/core/kernel/failure-log.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { sessionIsLive } from "../src/features/access/core/sessions.ts";
import { sweepConnectTransactions } from "../src/features/ai/core/openrouter-connect.ts";
import { Instance, ORIGIN, SECRET_KEY } from "./instance.ts";

const signedInCookie = async (instance: Instance, key: string): Promise<string> => {
  const response = await instance.fetch("/api/login", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  assert.equal(response.status, 204);
  const [cookie] = response.headers.getSetCookie();
  assert.ok(cookie !== undefined, "the sign-in sets a session cookie");
  assert.match(cookie, /; HttpOnly(?:;|$)/u);

  return cookie.split(";")[0] ?? "";
};

const CLOSE_FAILURE = { event: "test-instance-close-failed", fields: {} };

const withOwner = async (run: (instance: Instance, key: string) => Promise<void>) => {
  const instance = await Instance.start({
    fresh: true,
    publicOrigin: ORIGIN,
    secretKey: SECRET_KEY,
  });

  await withCleanup(
    CLOSE_FAILURE,
    async () => run(instance, await instance.setUp()),
    () => instance.close(),
  );
};

const itemsStatusWith = async (instance: Instance, cookie: string): Promise<number> =>
  (await instance.fetch("/api/items", { headers: { cookie } })).status;

describe("the Instance refuses a session cookie with 401 as soon as the owner ends that session", () => {
  it("refuses the cookie of a browser that signed out, when a copy of it is sent again", () =>
    withOwner(async (instance) => {
      const signedOut = instance.ownerCookie;
      assert.equal(await itemsStatusWith(instance, signedOut), 200);

      assert.equal((await instance.send("POST", "/api/logout")).status, 204);

      assert.equal(await itemsStatusWith(instance, signedOut), 401);
    }));

  it("refuses the cookie of every browser after Sign out everywhere", () =>
    withOwner(async (instance, key) => {
      const caller = instance.ownerCookie;
      const other = await signedInCookie(instance, key);
      assert.equal(await itemsStatusWith(instance, other), 200);

      assert.equal((await instance.send("POST", "/api/logout/all")).status, 204);

      assert.deepEqual(
        [await itemsStatusWith(instance, caller), await itemsStatusWith(instance, other)],
        [401, 401],
      );
    }));

  it("refuses the cookie of every earlier session once a changed owner key is activated", () =>
    withOwner(async (instance, key) => {
      const changer = instance.ownerCookie;
      const other = await signedInCookie(instance, key);
      const { ownerKey } = await instance.read("POST", "/api/owner-key", OwnerKeyResponseSchema, {
        currentKey: key,
      });
      assert.equal(await itemsStatusWith(instance, other), 200);

      assert.equal(
        (await instance.send("POST", "/api/owner-key/activate", { key: ownerKey })).status,
        204,
      );

      assert.deepEqual(
        [await itemsStatusWith(instance, changer), await itemsStatusWith(instance, other)],
        [401, 401],
      );
      assert.equal((await instance.send("GET", "/api/items")).status, 200);
    }));
});

describe("the Instance refuses a session cookie with 401 from the moment the session expires", () => {
  it("answers from a read, keeps another browser signed in, and leaves the expired session to the next sign-in and its OpenRouter attempt to the sweep", (t) =>
    withOwner(async (instance, key) => {
      const { core, database } = instance;
      const expired = instance.ownerCookie;
      const live = await signedInCookie(instance, key);
      const sessionId = expired.slice(expired.indexOf("=") + 1);
      const digest = digestOf(core.crypto, sessionId);
      const expiresAt = Date.now();
      const stored = () => [
        database.rowCount("sessions", "digest = ? and expires_at = ?", digest, expiresAt),
        database.rowCount("openrouter_connect_transactions"),
      ];
      const seenBy = async (cookie: string) => {
        const answer = await instance.fetch("/api/session", { headers: { cookie } });

        return [
          await itemsStatusWith(instance, cookie),
          SessionStateSchema.parse(await answer.json()).state,
        ];
      };

      const started = await instance.send(
        "POST",
        "/api/settings/ai/openrouter/start",
        { model: "openai/gpt-4o-mini", revision: 0 },
        { "sec-fetch-site": "same-origin" },
      );
      const { authorizationUrl } = ConnectStartResponseSchema.parse(JSON.parse(started.body));
      const state = new URL(authorizationUrl).searchParams.get("state") ?? "";

      await sweepConnectTransactions(core.db);

      const deleteFrom = core.db.delete.bind(core.db);
      const claimed = t.mock.method(core.db, "delete", (...args: Parameters<typeof deleteFrom>) => {
        database.exec("update sessions set expires_at = ? where digest = ?", expiresAt, digest);

        return deleteFrom(...args);
      });
      const returned = await instance.fetch(
        `/api/settings/ai/openrouter/callback?code=a-code&state=${state}`,
        { headers: { cookie: expired }, redirect: "manual" },
      );
      claimed.mock.restore();
      assert.deepEqual(
        [returned.status, returned.headers.get("location"), claimed.mock.callCount(), stored()],
        [303, returnAddress("incomplete"), 1, [1, 1]],
      );

      assert.deepEqual(
        await Promise.all(
          [expiresAt - 1, expiresAt].map((now) =>
            guardHolds(core.db, sessionIsLive(core.crypto, sessionId, now)),
          ),
        ),
        [true, false],
      );
      assert.deepEqual(
        [await seenBy(expired), await seenBy(live)],
        [
          [401, "signed-out"],
          [200, "signed-in"],
        ],
      );
      assert.deepEqual(stored(), [1, 1]);

      await sweepConnectTransactions(core.db);
      assert.deepEqual(stored(), [1, 0]);

      await signedInCookie(instance, key);
      assert.deepEqual(stored(), [0, 0]);
      assert.equal(await itemsStatusWith(instance, expired), 401);
    }));
});
