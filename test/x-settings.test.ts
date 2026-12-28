import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import {
  X_API_CHECK_LIMIT_MICROS,
  X_API_DAY_LIMIT_MICROS,
  X_API_ITEM_LIMIT_MICROS,
  XApiSettingsViewSchema,
} from "../src/core/contract/x-api-contract.ts";
import { XSettingsViewSchema } from "../src/core/contract/x-settings-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { loadXApi } from "../src/features/x/core/x-api-token.ts";
import { autoReaderOf } from "../src/features/x/core/x-settings.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const PATH = "/api/settings/x";

const DEFAULT_LIMITS = {
  checkLimitMicros: X_API_CHECK_LIMIT_MICROS,
  itemLimitMicros: X_API_ITEM_LIMIT_MICROS,
  dayLimitMicros: X_API_DAY_LIMIT_MICROS,
};

describe("the X settings report the reader of X links and let the owner choose it, to the signed-in owner only", () => {
  let instance: Instance;
  let token = "";

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    ({ value: token } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: "x-settings",
      scopes: ["read", "add"],
    }));
  });

  afterAll(() => instance.close());

  it("answers 403 to an agent token, for the read and for the change", async () => {
    const savedReader = (await instance.read("GET", PATH, XSettingsViewSchema)).reader;
    const reader = savedReader === "x-api" ? "auto" : "x-api";
    assert.equal((await instance.sendWithToken(token, "GET", PATH)).status, 403);
    assert.equal((await instance.sendWithToken(token, "PUT", PATH, { reader })).status, 403);
    assert.equal((await instance.read("GET", PATH, XSettingsViewSchema)).reader, savedReader);
  });
});

const seal = async (secretKey: string) => {
  const sealer = await sealedSecrets(secretKey);

  assert.ok(sealer !== null);

  return sealer.seal("synthetic-bearer-token", SEALED_AS.xApiToken);
};

const tokenState = async (instance: Instance) =>
  (await instance.read("GET", "/api/settings/x-api", XApiSettingsViewSchema)).token;

describe("the X API token is reported by whether the Instance can open it", () => {
  it("reads no-sealing-key without a sealing key, unreadable under another key and saved under its own", async () => {
    const bare = await Instance.start();
    const keyed = await Instance.start({ secretKey: SECRET_KEY });
    const insert = "insert into x_api_settings (id, sealed_token) values (1, ?)";

    try {
      await bare.setUp();
      await keyed.setUp();
      assert.equal(await tokenState(bare), "no-sealing-key");

      bare.database.exec(insert, await seal("ab".repeat(32)));
      assert.equal(await tokenState(bare), "no-sealing-key");

      assert.equal(await tokenState(keyed), "none");
      keyed.database.exec(insert, await seal("ab".repeat(32)));
      assert.equal(await tokenState(keyed), "unreadable");
      keyed.database.exec("update x_api_settings set sealed_token = ?", await seal(SECRET_KEY));
      assert.equal(await tokenState(keyed), "saved");
    } finally {
      await bare.close();
      await keyed.close();
    }
  });
});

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
    (await instance.send("PUT", LIMITS, { ...stored, previous: DEFAULT_LIMITS })).status,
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

  const first = { ...limits, previous: DEFAULT_LIMITS };

  assert.equal((await instance.send("PUT", "/api/settings/x-api/limits", first)).status, 200);

  for (const token of ["first-token", "second-token"]) {
    assert.equal((await instance.send("PUT", "/api/settings/x-api", { token })).status, 200);
    assert.deepEqual(await loadXApi(instance.core), { auth: { kind: "token", token }, limits });
  }
});
