import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OwnerKeyResponseSchema } from "../src/core/contract/access-wire.ts";
import { withCleanup } from "../src/core/kernel/failure-log.ts";
import { Instance, ORIGIN } from "./instance.ts";

const signedInCookie = async (instance: Instance, key: string): Promise<string> => {
  const response = await instance.fetch("/api/login", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  assert.equal(response.status, 204);
  const [cookie] = response.headers.getSetCookie();
  assert.ok(cookie !== undefined, "the sign-in sets a session cookie");

  return cookie.split(";")[0] ?? "";
};

const CLOSE_FAILURE = { event: "test-instance-close-failed", fields: {} };

const withOwner = async (run: (instance: Instance, key: string) => Promise<void>) => {
  const instance = await Instance.start({ fresh: true });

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
