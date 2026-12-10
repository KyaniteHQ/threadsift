import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { OwnerKeyResponseSchema, SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import { ConnectStartResponseSchema } from "../src/core/contract/openrouter-contract.ts";
import { Instance, SETUP_CODE, SECRET_KEY } from "./instance.ts";
import { createAgentToken } from "./mcp-client.ts";
import { WRONG_KEY, databaseNameOf } from "./session-fixtures.ts";

const WRONG_SETUP_CODE = "a-wrong-setup-code";

describe("the owner takes a new Instance from first run to a signed-in session with the setup code", () => {
  let instance: Instance;
  let database: string;
  let key: string;

  before(async () => {
    instance = await Instance.start({ fresh: true });
  });

  after(() => instance.close());

  const sessionState = async () =>
    (await instance.read("GET", "/api/session", SessionStateSchema)).state;

  it("asks for setup while no owner exists and refuses the library", async () => {
    assert.deepEqual(await instance.read("GET", "/api/session", SessionStateSchema), {
      state: "setup",
      code: "set",
    });
    assert.equal((await instance.send("GET", "/api/items")).status, 401);
  });

  it("answers a HEAD of the session check as its GET without the body", async () => {
    assert.deepEqual(await instance.send("HEAD", "/api/session"), { status: 200, body: "" });
  });

  it("refuses a wrong setup code and creates no owner", async () => {
    const refused = await instance.send("POST", "/api/setup", {
      code: WRONG_SETUP_CODE,
    });

    assert.equal(refused.status, 403);
    assert.equal(ErrorResponseSchema.parse(JSON.parse(refused.body)).code, "wrong-setup-code");
    assert.equal(await sessionState(), "setup");
  });

  it("keeps setup open until the latest owner key is activated", async () => {
    const first = await instance.send("POST", "/api/setup", { code: SETUP_CODE });
    assert.equal(first.status, 200);
    const superseded = OwnerKeyResponseSchema.parse(JSON.parse(first.body)).ownerKey;
    assert.equal(await sessionState(), "setup");
    assert.equal((await instance.send("POST", "/api/login", { key: superseded })).status, 403);

    key = (await instance.read("POST", "/api/setup", OwnerKeyResponseSchema, { code: SETUP_CODE }))
      .ownerKey;
    const refused = await instance.send("POST", "/api/owner-key/activate", { key: superseded });
    assert.equal(refused.status, 409);
    assert.equal((await instance.send("POST", "/api/owner-key/activate", { key })).status, 204);
    assert.equal(await sessionState(), "signed-in");
    assert.equal((await instance.send("GET", "/api/items")).status, 200);

    database = await databaseNameOf(instance);

    assert.match(database, /^[0-9a-f]{32}$/u);
  });

  it("takes no second owner once one exists", async () => {
    const second = await instance.send("POST", "/api/setup", {
      code: SETUP_CODE,
    });

    assert.equal(second.status, 409);
  });

  it("signs out and refuses the library again, to a Basic header with a Bearer challenge", async () => {
    assert.equal((await instance.send("POST", "/api/logout")).status, 204);
    assert.equal(await sessionState(), "signed-out");
    assert.equal((await instance.send("GET", "/api/items")).status, 401);

    const basic = await instance.fetch("/api/items", { headers: { authorization: "Basic abc" } });

    assert.equal(basic.status, 401);
    assert.equal(basic.headers.get("www-authenticate"), "Bearer");
  });

  it("refuses a wrong owner key and stays signed out", async () => {
    const refused = await instance.send("POST", "/api/login", { key: WRONG_KEY });

    assert.equal(refused.status, 403);
    assert.equal(ErrorResponseSchema.parse(JSON.parse(refused.body)).code, "wrong-owner-key");
    assert.equal(await sessionState(), "signed-out");
  });

  it("signs in again with the right owner key, to the database of the same name", async () => {
    assert.equal((await instance.send("POST", "/api/login", { key: ` ${key} ` })).status, 204);
    assert.equal(await databaseNameOf(instance), database);
    assert.equal((await instance.send("GET", "/api/items")).status, 200);
  });

  it("answers every session check with Cache-Control: no-store and names the database to the owner only", async () => {
    const owner = await instance.request("/api/session");
    const anyone = await instance.fetch("/api/session");

    assert.deepEqual(
      [owner.headers.get("cache-control"), anyone.headers.get("cache-control")],
      ["no-store", "no-store"],
    );
    assert.deepEqual(await anyone.json(), {
      state: "signed-out",
      needsOwnerKey: false,
      resetWay: "environment",
    });
  });
});

type Row = readonly [
  method: string,
  path: string,
  status: number,
  allow: ReadonlyArray<string> | null,
  header?: readonly [name: string, value: string],
];

const UNMATCHED: ReadonlyArray<Row> = [
  ["POST", "/api/nonsense", 404, null],
  ["GET", "/api/tokens/1/nonsense", 404, null],
  ["PATCH", "/api/items/1", 405, ["GET", "HEAD", "DELETE"]],
  ["PUT", "/api/tokens/1", 405, ["PATCH", "DELETE"]],
  ["GET", "/api/logout", 405, ["POST"]],
  ["OPTIONS", "/api/ai-tasks/1/result", 405, ["POST"]],
  ["DELETE", "/api/ai-tasks/1", 405, ["GET", "HEAD"], ["cache-control", "no-store"]],
  ["POST", "/api/settings/ai/openrouter/callback", 405, ["GET"]],
  ["DELETE", "/api/settings/ai/openrouter/start", 405, ["POST"], ["cache-control", "no-store"]],
  [
    "DELETE",
    "/api/files/items/1/a.png",
    405,
    ["GET", "HEAD"],
    ["x-content-type-options", "nosniff"],
  ],
  ["PUT", "/api/export/1/download", 405, ["GET", "HEAD"], ["x-content-type-options", "nosniff"]],
  ["GET", "/api/files/nothing", 404, null, ["x-content-type-options", "nosniff"]],
];

function allowedBy(response: Readonly<Response>): Array<string> | null {
  return response.headers.get("allow")?.split(", ").toSorted() ?? null;
}

const expected = ([, , status, allow, header]: Row) => ({
  status,
  allow: allow?.toSorted() ?? null,
  header: header?.[1],
});

describe("a request that matches no route answers 404, or 405 with Allow, and an anonymous caller gets 401", () => {
  let instance: Instance;
  let callers: ReadonlyArray<Readonly<Record<string, string>>>;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const all = await createAgentToken(instance, "all", ["read", "add", "digest", "delete"]);
    const addOnly = await createAgentToken(instance, "add", ["add"]);

    callers = [
      { cookie: instance.ownerCookie },
      { authorization: `Bearer ${all.value}` },
      { authorization: `Bearer ${addOnly.value}` },
    ];
  });

  after(() => instance.close());

  const answered = async (
    headers: Readonly<Record<string, string>>,
    [method, path, , , header]: Row,
  ) => {
    const response = await instance.fetch(path, { method, headers });

    return {
      status: response.status,
      allow: allowedBy(response),
      header: header === undefined ? undefined : response.headers.get(header[0]),
    };
  };

  it("gives the owner and each token the same answer, with the cache headers of the path", async () => {
    const answers = await Promise.all(
      callers.map((headers) => Promise.all(UNMATCHED.map((row) => answered(headers, row)))),
    );

    assert.deepEqual(
      answers,
      callers.map(() => UNMATCHED.map((row) => expected(row))),
    );
  });

  it("gives a caller with no credential 401 and no Allow on the same requests", async () => {
    assert.deepEqual(
      await Promise.all(UNMATCHED.map((row) => answered({}, row))),
      UNMATCHED.map((row) =>
        Object.assign(expected(row), {
          status: 401,
          allow: null,
        }),
      ),
    );
  });

  it("answers a method that /share lacks with 405 and the methods of /share, to a caller with no credential too", async () => {
    const answers = await Promise.all(
      ["PUT", "DELETE"].map((method) => instance.fetch("/share", { method })),
    );

    assert.deepEqual(
      answers.map((response) => [response.status, allowedBy(response)]),
      [
        [405, ["GET", "HEAD", "POST"]],
        [405, ["GET", "HEAD", "POST"]],
      ],
    );
  });
});

describe("a HEAD on the OpenRouter callback", () => {
  const CALLBACK = "/api/settings/ai/openrouter/callback";
  let instance: Instance;

  const attempts = () => instance.database.rowCount("openrouter_connect_transactions");

  before(async () => {
    instance = await Instance.start({ publicOrigin: "http://localhost", secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("answers 405 with Allow: GET, leaves the started attempt unclaimed, and gives a POST the same Allow", async () => {
    const started = await instance.send(
      "POST",
      "/api/settings/ai/openrouter/start",
      { model: "openai/gpt-4o-mini", revision: 0 },
      { "sec-fetch-site": "same-origin" },
    );

    assert.equal(started.status, 201);

    const { authorizationUrl } = ConnectStartResponseSchema.parse(JSON.parse(started.body));
    const state = new URL(authorizationUrl).searchParams.get("state");
    const headers = { cookie: instance.ownerCookie };

    const head = await instance.fetch(`${CALLBACK}?code=a-code&state=${state}`, {
      method: "HEAD",
      headers,
    });

    const post = await instance.fetch(CALLBACK, { method: "POST", headers });

    assert.deepEqual(
      [head, post].map((response) => [
        response.status,
        allowedBy(response),
        response.headers.get("cache-control"),
      ]),
      [
        [405, ["GET"], "no-store"],
        [405, ["GET"], "no-store"],
      ],
    );
    assert.equal(attempts(), 1);
  });
});
