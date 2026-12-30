import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { OwnerKeyResponseSchema, SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import {
  AddPasskeyChallengeSchema,
  PasskeyChallengeSchema,
  PasskeyListSchema,
} from "../src/core/contract/passkey-wire.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { owner, passkeys, sessions } from "../src/core/schema/schema.ts";
import { Instance, ORIGIN, SECRET_KEY } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { passkeyDevice } from "./passkey-device.ts";

const PAGE = { "sec-fetch-site": "same-origin" };
const SITE = { origin: ORIGIN, host: "localhost" };
const OTHER_PORT = "http://localhost:3000";
const FIVE_MINUTES = 5 * 60_000;
const ELSEWHERE = "passkey-elsewhere";
const RESET_CODE = "r".repeat(32);

type Device = ReturnType<typeof passkeyDevice>;
type Asked = Partial<Parameters<Device["signed"]>[0]>;

let instance: Instance;
let key: string;

function start(options: Parameters<typeof Instance.start>[0] = {}) {
  return Instance.start({ fresh: true, secretKey: SECRET_KEY, ...options });
}

async function restart(publicOrigin?: string) {
  await instance.close();
  instance = await start({ publicOrigin });
  key = await instance.setUp();
}

function beforeNextBatch(run: (db: Database) => Promise<void>) {
  const { db } = instance.core;
  const batch = db.batch.bind(db);

  vi.spyOn(db, "batch").mockImplementationOnce(async (...args: Parameters<typeof batch>) => {
    await run(db);

    return batch(...args);
  });
}

function post(path: string, body: Json = {}, headers: Readonly<Record<string, string>> = PAGE) {
  return instance.send("POST", path, body, headers);
}

function codeOf({ body }: Answer) {
  return body === "" ? "ok" : ErrorResponseSchema.parse(JSON.parse(body)).code;
}

async function addChallenge() {
  const { body } = await post("/api/passkeys/challenge", { currentKey: key });

  return AddPasskeyChallengeSchema.parse(JSON.parse(body)).challenge;
}

async function add(device: Device, asked: Asked = {}, currentKey = key) {
  const challenge = asked.challenge ?? (await addChallenge());
  const credential = device.created({ ...SITE, ...asked, challenge });

  return codeOf(await post("/api/passkeys", { name: "Laptop", currentKey, challenge, credential }));
}

async function added(device = passkeyDevice()) {
  assert.equal(await add(device), "ok");

  return device;
}

async function signInChallenge() {
  const { body } = await post("/api/login/passkey/challenge");

  return PasskeyChallengeSchema.parse(JSON.parse(body)).challenge;
}

async function login(device: Device, asked: Asked = {}, id = device.id) {
  const challenge = asked.challenge ?? (await signInChallenge());
  const credential = { ...device.signed({ ...SITE, ...asked, challenge }), id, rawId: id };

  return codeOf(await post("/api/login/passkey", { challenge, credential }));
}

async function saved() {
  return (await instance.read("GET", "/api/passkeys", PasskeyListSchema)).passkeys;
}

beforeEach(async () => {
  instance = await start({ publicOrigin: ORIGIN, resetCode: RESET_CODE });
  key = await instance.setUp();
});

afterEach(async () => {
  vi.useRealTimers();
  await instance.close();
});

describe("a passkey opens the library only as the owner's own answer to a fresh question", () => {
  it.each([ORIGIN, undefined])(
    "signs in again and again with a counter that stays 0, once per challenge, and only from the page where it was added (public origin %s)",
    async (publicOrigin) => {
      await restart(publicOrigin);
      const device = await added();
      await instance.send("POST", "/api/logout");
      assert.equal((await instance.send("GET", "/api/v1/items")).status, 401);
      const state = await instance.read("GET", "/api/session", SessionStateSchema);
      assert.partialDeepStrictEqual(state, { state: "signed-out", passkey: true });

      const challenge = await signInChallenge();
      assert.equal(await login(device, { challenge }), "ok");
      assert.equal((await instance.send("GET", "/api/v1/items")).status, 200);
      assert.equal(await login(device, { challenge }), "passkey-refused");
      assert.equal(await login(device), "ok");
      assert.equal(await login(device, { challenge }), "passkey-refused");
      assert.equal(await login(device, { origin: OTHER_PORT }), "passkey-refused");
    },
  );

  it("refuses an answer made for another port of the same name, also when the caller names that port as its own address", async () => {
    await restart();
    const device = await added();
    const challenge = await signInChallenge();
    const credential = device.signed({ ...SITE, origin: OTHER_PORT, challenge });
    const answer = await post(
      `${OTHER_PORT}/api/login/passkey`,
      { challenge, credential },
      { ...PAGE, origin: OTHER_PORT },
    );
    assert.equal(codeOf(answer), "passkey-unknown");
  });

  it("starts one session for two copies of one answer at the same moment", async () => {
    const device = await added();
    const challenge = await signInChallenge();
    const both = await Promise.all([login(device, { challenge }), login(device, { challenge })]);
    assert.deepEqual(new Set(both), new Set(["ok", "passkey-refused"]));
  });

  it("refuses a missing person check, another host, another device, a forged or late challenge, and a counter that went back", async () => {
    const device = await added();
    assert.equal(await login(device, { verified: false }), "passkey-refused");
    assert.equal(await login(device, { host: "evil.example" }), "passkey-refused");
    assert.equal(await login(passkeyDevice(), {}, device.id), "passkey-refused");
    assert.equal(await login(passkeyDevice()), "passkey-unknown");

    const broken = [
      "AAAA",
      ...["a.b.!!", `x.${String(Date.now() + 1000)}.AAAA`].map((text) => base64(text)),
    ];
    for (const challenge of [...broken, await addChallenge()]) {
      assert.equal(await login(device, { challenge }), "passkey-refused");
    }

    assert.equal(await login(device, { counter: 5 }), "ok");
    assert.equal(await login(device, { counter: 5 }), "passkey-refused");
    const late = await signInChallenge();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + FIVE_MINUTES });
    assert.equal(await login(device, { challenge: late, counter: 6 }), "passkey-refused");
  });

  it("refuses to sign in when the owner key changes or the passkey goes while the answer is checked", async () => {
    const device = await added();
    beforeNextBatch(async (db) => {
      await db.update(owner).set({ keyDigest: "another" });
    });
    assert.equal(await login(device), "passkey-refused");
    beforeNextBatch(async (db) => {
      await db.delete(passkeys);
    });
    assert.equal(await login(device), "passkey-refused");
  });
});

describe("a passkey works only at its own address", () => {
  const NAMED = "https://library.example";

  it.each([
    ["accepts an https name", undefined, NAMED, NAMED, "asked"],
    ["accepts a Host with :443", undefined, "http://library.example:443", NAMED, "asked"],
    [
      "refuses an http name",
      undefined,
      "http://library.example",
      "http://library.example",
      ELSEWHERE,
    ],
    ["refuses an https IP address", undefined, "https://192.0.2.7", "https://192.0.2.7", ELSEWHERE],
    [
      "refuses any host but the public origin",
      NAMED,
      "https://old.example",
      "https://old.example",
      ELSEWHERE,
    ],
  ])("%s", async (_, publicOrigin, address, origin, answer) => {
    await restart(publicOrigin);
    const path = `${address}/api/login/passkey/challenge`;
    const { status, body } = await post(path, {}, { ...PAGE, origin });
    assert.equal(status === 200 ? "asked" : codeOf({ status, body }), answer);
  });

  it("is offered and known only there, so that the same device can add one at a new address", async () => {
    await restart();
    const device = await added();
    const asked = { currentKey: key };
    const here = await post("/api/passkeys/challenge", asked);
    const path = `${OTHER_PORT}/api/passkeys/challenge`;
    const there = await post(path, asked, { ...PAGE, origin: OTHER_PORT });
    assert.deepEqual(
      [here, there].map(({ body }) => AddPasskeyChallengeSchema.parse(JSON.parse(body)).known),
      [[device.id], []],
    );

    await instance.send("POST", "/api/logout");
    const state = await instance.read("GET", `${OTHER_PORT}/api/session`, SessionStateSchema);
    assert.partialDeepStrictEqual(state, { state: "signed-out", passkey: false });
  });
});

describe("a passkey is added and removed only by the owner in person", () => {
  it("asks for the owner key at each step", async () => {
    const wrong = { currentKey: "tso_wrong" };
    assert.equal(codeOf(await post("/api/passkeys/challenge", wrong)), "wrong-owner-key");
    assert.equal(await add(passkeyDevice(), {}, wrong.currentKey), "wrong-owner-key");
    const device = await added();
    const path = `/api/passkeys/${String((await saved())[0]?.id)}`;
    assert.equal(codeOf(await instance.send("DELETE", path, wrong)), "wrong-owner-key");
    assert.equal(codeOf(await instance.send("DELETE", path, { currentKey: key })), "ok");
    assert.equal(await login(device), "passkey-unknown");
  });

  it("refuses a missing person check, another origin, a used, late or foreign challenge, and a passkey it has", async () => {
    const device = passkeyDevice();
    assert.equal(await add(device, { verified: false }), "passkey-refused");
    assert.equal(await add(device, { origin: OTHER_PORT }), "passkey-refused");
    assert.equal(await add(device, { challenge: await signInChallenge() }), "passkey-refused");

    const challenge = await addChallenge();
    assert.equal(await add(device, { challenge }), "ok");
    assert.equal(await add(passkeyDevice(), { challenge }), "passkey-refused");
    assert.equal(await add(device), "passkey-refused");

    const elsewhere = await addChallenge();
    await instance.send("POST", "/api/login", { key });
    assert.equal(await add(passkeyDevice(), { challenge: elsewhere }), "passkey-refused");

    const late = await addChallenge();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + FIVE_MINUTES });
    assert.equal(await add(passkeyDevice(), { challenge: late }), "passkey-refused");
    assert.equal((await saved()).length, 1);
  });

  it("refuses to add when the owner key changes or the session ends while the answer is checked", async () => {
    beforeNextBatch(async (db) => {
      await db.delete(sessions);
    });
    assert.equal(await add(passkeyDevice()), "passkey-refused");
    await instance.send("POST", "/api/login", { key });
    beforeNextBatch(async (db) => {
      await db.update(owner).set({ keyDigest: "another" });
    });
    assert.equal(await add(passkeyDevice()), "passkey-refused");
    assert.deepEqual(await saved(), []);
  });

  it.each([
    ["/api/owner-key", () => ({ currentKey: key })],
    ["/api/owner-key/reset", () => ({ code: RESET_CODE })],
  ])("goes when a new owner key from %s is activated", async (path, body) => {
    const device = await added();
    const challenge = await signInChallenge();
    const { ownerKey } = await instance.read("POST", path, OwnerKeyResponseSchema, body());
    assert.equal((await saved()).length, 1);
    assert.equal((await post("/api/owner-key/activate", { key: ownerKey })).status, 204);
    assert.equal(await login(device, { challenge }), "passkey-refused");
    assert.equal(await login(device), "passkey-unknown");
  });
});

describe("the passkey routes answer only the app's own page and the owner", () => {
  it.each([
    "/api/passkeys/challenge",
    "/api/passkeys",
    "/api/login/passkey/challenge",
    "/api/login/passkey",
  ])("%s refuses another page, and one that sends no Sec-Fetch-Site", async (path) => {
    const device = await added();
    const adding = path.startsWith("/api/passkeys");
    const challenge = adding ? await addChallenge() : await signInChallenge();
    const asked = { ...SITE, challenge };
    const credential = adding ? passkeyDevice().created(asked) : device.signed(asked);
    const body = { name: "Laptop", currentKey: key, challenge, credential };

    for (const headers of [
      {},
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
      { ...PAGE, origin: OTHER_PORT },
    ]) {
      assert.equal(codeOf(await post(path, body, headers)), ELSEWHERE);
    }

    assert.ok((await post(path, body)).status < 300);
  });
});

function base64(text: string) {
  return Buffer.from(text).toString("base64url");
}
