import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import { OwnerKeyResponseSchema, SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { digestOf } from "../src/core/contract/encoding.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { withCleanup } from "../src/core/kernel/failure-log.ts";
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
  assert.match(cookie, /; Max-Age=2592000(?:;|$)/u);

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
  (await instance.fetch("/api/v1/items", { headers: { cookie } })).status;

describe("the Instance refuses a session cookie with 401 as soon as the owner ends that session", () => {
  it("refuses the cookie of a browser that signed out, when a copy of it is sent again", () =>
    withOwner(async (instance) => {
      const signedOut = instance.ownerCookie;
      assert.equal(await itemsStatusWith(instance, signedOut), 200);

      assert.equal((await instance.send("POST", "/api/logout")).status, 204);

      assert.equal(await itemsStatusWith(instance, signedOut), 401);
    }));

  it("keeps another browser signed in when one signs out, and has the one drop its cookie and its stored answers", () =>
    withOwner(async (instance, key) => {
      const other = await signedInCookie(instance, key);
      const answer = await instance.request("/api/logout", { method: "POST" });

      assert.equal(answer.status, 204);
      assert.equal(answer.headers.get("clear-site-data"), '"cache"');
      assert.match(
        answer.headers.getSetCookie()[0] ?? "",
        /^__Host-threadsift_session=;.*Max-Age=0/u,
      );
      assert.equal(await itemsStatusWith(instance, other), 200);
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
      assert.equal((await instance.send("GET", "/api/v1/items")).status, 200);
    }));

  it("keeps the old owner key when the browser that asked for a new one signed out before it was activated", () =>
    withOwner(async (instance, key) => {
      const { ownerKey } = await instance.read("POST", "/api/owner-key", OwnerKeyResponseSchema, {
        currentKey: key,
      });

      assert.equal((await instance.send("POST", "/api/logout")).status, 204);
      assert.equal(
        (await instance.send("POST", "/api/owner-key/activate", { key: ownerKey })).status,
        409,
      );
      assert.equal(await itemsStatusWith(instance, await signedInCookie(instance, key)), 200);
    }));
});

describe("the Instance refuses a session cookie with 401 from the moment the session expires", () => {
  it("refuses the expired session cookie and keeps another browser signed in for 30 days", () =>
    withOwner(async (instance, key) => {
      const { core, database } = instance;
      const expired = instance.ownerCookie;
      const live = await signedInCookie(instance, key);
      const sessionId = expired.slice(expired.indexOf("=") + 1);
      const digest = digestOf(core.crypto, sessionId);
      const expiresAt = Date.now();
      database.exec("update sessions set expires_at = ? where digest = ?", expiresAt, digest);
      const seenBy = async (cookie: string) => {
        const answer = await instance.fetch("/api/session", { headers: { cookie } });

        assert.equal(answer.status, 200);

        return [
          await itemsStatusWith(instance, cookie),
          SessionStateSchema.parse(await answer.json()).state,
        ];
      };

      assert.deepEqual(
        [await seenBy(expired), await seenBy(live)],
        [
          [401, "signed-out"],
          [200, "signed-in"],
        ],
      );

      let now = expiresAt + 29 * DAY_MS;

      vi.spyOn(Date, "now").mockImplementation(() => now);
      assert.equal(await itemsStatusWith(instance, live), 200);
      now += 2 * DAY_MS;
      assert.equal(await itemsStatusWith(instance, live), 401);
    }));
});
