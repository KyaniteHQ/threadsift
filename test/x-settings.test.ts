import assert from "node:assert/strict";

import { it } from "vitest";

import { loadXApi } from "../src/features/x/core/x-api-token.ts";
import { autoReaderOf } from "../src/features/x/core/x-settings.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { X_API_DEFAULT_LIMITS } from "./x-check-fixtures.ts";

it("reads X by itself with the Grok Bot before the paid X API", () => {
  assert.deepEqual(
    [
      autoReaderOf({ bot: "ready", apiSaved: true }),
      autoReaderOf({ bot: "ready", apiSaved: false }),
      autoReaderOf({ bot: "not-configured", apiSaved: true }),
      autoReaderOf({ bot: "not-configured", apiSaved: false }),
    ],
    [
      { reader: "grok-bot", because: "bot-ready" },
      { reader: "grok-bot", because: "bot-ready" },
      { reader: "x-api", because: "api-token-saved" },
      { reader: null, because: "no-reader" },
    ],
  );
});

it("keeps limits that another device changed, and answers 409, when they are saved from an older screen", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const stored = {
    checkLimitMicros: 1_000_000,
    itemLimitMicros: 2_000_000,
    dayLimitMicros: 3_000_000,
  };
  const LIMITS = "/api/settings/x-api/limits";
  const saved = async (previous: typeof stored) =>
    (
      await instance.send("PUT", LIMITS, {
        ...stored,
        dayLimitMicros: 4_000_000,
        previous,
      })
    ).status;

  assert.equal((await instance.send("PUT", LIMITS, stored)).status, 400);
  assert.equal(
    (await instance.send("PUT", LIMITS, { ...stored, previous: X_API_DEFAULT_LIMITS })).status,
    200,
  );

  for (const field of ["checkLimitMicros", "itemLimitMicros", "dayLimitMicros"] as const) {
    assert.equal(await saved({ ...stored, [field]: 2_500_000 }), 409, field);
  }

  assert.deepEqual((await loadXApi(instance.core)).limits, stored);
  assert.equal(await saved(stored), 200);
});

it("uses the X API token that was saved last, and keeps the limits that were saved before it", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const limits = {
    checkLimitMicros: 1_000_000,
    itemLimitMicros: 2_000_000,
    dayLimitMicros: 3_000_000,
  };

  const first = { ...limits, previous: X_API_DEFAULT_LIMITS };

  assert.equal((await instance.send("PUT", "/api/settings/x-api/limits", first)).status, 200);

  for (const token of ["first-token", "second-token"]) {
    assert.equal((await instance.send("PUT", "/api/settings/x-api", { token })).status, 200);
    const saved = await loadXApi(instance.core);

    assert.deepEqual([saved.auth, saved.limits], [{ kind: "token", token }, limits]);
  }
});
