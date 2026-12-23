import assert from "node:assert/strict";
import { it } from "node:test";

import { createApp } from "../src/http/app.ts";
import { atBatch } from "./batch-changes.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { failingStatement } from "./reading-fixtures.ts";

const NOW_HEADER = "threadsift-now";

const NOW = 1_800_000_000_000;

const json = (method: string, body: string) => ({
  method,
  body,
  headers: { "content-type": "application/json" },
});

const stamped = (status: number) => [status, String(NOW)];

it("every API answer holds the Instance's time in threadsift-now, a refusal, a failure and an answer of the demo too", async (t) => {
  const instance = await Instance.start();

  t.after(() => instance.close());
  await instance.setUp();

  const id = await paste(instance, "timed", { title: "Timed" });
  const cookie = instance.ownerCookie;

  t.mock.method(Date, "now", () => NOW);

  const asked = async (path: string, init: RequestInit = {}) => {
    const response = await instance.request(path, init);

    return [response.status, response.headers.get(NOW_HEADER)];
  };
  assert.deepEqual(await asked("/api/session"), stamped(200));
  assert.deepEqual(await asked("/api/openapi.json"), stamped(200));
  assert.deepEqual(await asked("/api/items", { method: "HEAD" }), stamped(200));
  assert.deepEqual(await asked(`/api/items/${String(id)}`), stamped(200));
  assert.deepEqual(await asked("/api/items?sort=none"), stamped(400));
  assert.deepEqual(await asked(`/api/items/${String(id + 1)}`), stamped(404));
  assert.deepEqual(await asked("/api/files/items/1/none.png"), stamped(404));
  assert.deepEqual(await asked("/api/none"), stamped(404));
  assert.deepEqual(await asked("/api/items", { method: "PATCH" }), stamped(405));
  assert.deepEqual(
    await asked(`/api/items/${String(id)}/read`, json("PUT", '{"read":true,"itemRevision":999}')),
    stamped(409),
  );
  assert.deepEqual(
    await asked("/api/settings/look", json("PUT", JSON.stringify({ font: "x".repeat(70_000) }))),
    stamped(413),
  );
  assert.deepEqual(
    await asked(`/api/items/${String(id)}`, {
      method: "DELETE",
      headers: { "threadsift-database": "other" },
    }),
    stamped(412),
  );

  const signedOut = await instance.fetch("/api/items");

  assert.deepEqual([signedOut.status, signedOut.headers.get(NOW_HEADER)], stamped(401));

  const crossSite = await instance.fetch("/api/logout", {
    method: "POST",
    headers: { cookie, origin: "https://elsewhere.invalid", "content-type": "text/plain" },
  });

  assert.deepEqual([crossSite.status, crossSite.headers.get(NOW_HEADER)], stamped(403));

  const demo = createApp({
    ...instance.core,
    config: { ...instance.core.config, demoMode: true },
  });
  const read = await demo.request("/api/items");
  const refused = await demo.request("/api/items", { method: "POST", headers: { origin: ORIGIN } });

  assert.deepEqual([read.status, read.headers.get(NOW_HEADER)], stamped(200));
  assert.deepEqual([refused.status, refused.headers.get(NOW_HEADER)], stamped(403));

  const deleted = () => asked(`/api/items/${String(id)}`, { method: "DELETE" });
  const { db } = instance.core;

  assert.deepEqual(
    await atBatch(
      t,
      db,
      {
        holding: 'delete from "items"',
        change: ([first, ...rest]) => Promise.resolve([first, ...rest, failingStatement(db)]),
      },
      deleted,
    ),
    stamped(500),
  );
  assert.deepEqual(await deleted(), stamped(204));
});
