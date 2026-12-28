import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import {
  CONNECT_CALLBACK_PATH,
  CONNECT_START_PATH,
  ConnectStartResponseSchema,
  returnAddress,
} from "../src/core/contract/openrouter-contract.ts";
import { SECOND_MS } from "../src/core/contract/time-units.ts";
import { atClock } from "./clock-fixtures.ts";
import { revisionOf, storedSettings } from "./grok-bot-provider-fixtures.ts";
import { Instance, ORIGIN, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const MODEL = "free/model";

describe("Connect with OpenRouter", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY, publicOrigin: ORIGIN });
    await instance.setUp();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await instance.close();
  });

  const callbackPath = async () => {
    const started = await instance.send(
      "POST",
      CONNECT_START_PATH,
      { model: MODEL, revision: revisionOf(instance) },
      { "sec-fetch-site": "same-origin" },
    );

    assert.equal(started.status, 201, started.body);

    const { authorizationUrl } = ConnectStartResponseSchema.parse(JSON.parse(started.body));
    const state = new URL(authorizationUrl).searchParams.get("state");

    return `${CONNECT_CALLBACK_PATH}?code=a-code&state=${String(state)}`;
  };

  const connectedWithin = async (seconds: number, activeAfterSeconds: number) => {
    const start = Date.now();
    const path = await callbackPath();
    const redirects: Array<Promise<string | null>> = [];
    const firstCheck = Promise.withResolvers<null>();
    let passed = 0;

    vi.spyOn(instance.core.ai, "request").mockImplementation(async (input) => {
      const { url } = new Request(input);

      await setImmediate();

      if (url.endsWith("/auth/keys")) return Response.json({ key: "a-new-key" });

      firstCheck.resolve(null);

      return new Response(null, { status: passed >= activeAfterSeconds ? 200 : 401 });
    });

    await atClock(
      () => start + passed * SECOND_MS,
      () =>
        withSteppedClock(async (step) => {
          redirects.push(
            instance
              .request(path, { redirect: "manual" })
              .then((response) => response.headers.get("location")),
          );

          await firstCheck.promise;

          for (; passed < seconds; passed += 1) {
            for (let turn = 0; turn < 5; turn += 1) await setImmediate();
            await step(SECOND_MS);
          }
        }),
    );

    return Promise.all(redirects);
  };

  it("waits until OpenRouter turns the new key on", async () => {
    assert.deepEqual(await connectedWithin(60, 40), [returnAddress("connected")]);
    assert.deepEqual(
      storedSettings(instance).map(({ provider, model }) => [provider, model]),
      [["openrouter", MODEL]],
    );
  });

  it("keeps the key and says so when OpenRouter has not turned it on in time", async () => {
    assert.deepEqual(await connectedWithin(60, 50), [returnAddress("activation-pending")]);
    assert.equal(storedSettings(instance)[0]?.provider, "openrouter");
  });

  it("changes nothing and asks OpenRouter nothing when the attempt has expired", async () => {
    const path = await callbackPath();
    const before = storedSettings(instance);
    const asked = vi.spyOn(instance.core.ai, "request");

    instance.database.exec("update openrouter_connect_transactions set expires_at = 1");

    const response = await instance.request(path, { redirect: "manual" });

    assert.equal(response.headers.get("location"), returnAddress("incomplete"));
    assert.equal(asked.mock.calls.length, 0);
    assert.deepEqual(storedSettings(instance), before);
  });

  it("changes nothing when OpenRouter refuses the code", async () => {
    const path = await callbackPath();
    const before = storedSettings(instance);

    const openRouter = await listening(() => new Response(null, { status: 403 }));

    try {
      vi.spyOn(instance.core.ai, "request").mockImplementation(() => fetch(openRouter.url));

      const response = await instance.request(path, { redirect: "manual" });

      assert.equal(response.headers.get("location"), returnAddress("incomplete"));
      assert.deepEqual(storedSettings(instance), before);
    } finally {
      await openRouter.stop();
    }
  });
});
