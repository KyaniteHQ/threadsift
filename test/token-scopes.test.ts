import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { TokenListResponseSchema } from "../src/core/contract/access-wire.ts";
import { UNREADABLE_SCOPES } from "../src/core/contract/agent-token-contract.ts";
import {
  ItemReadResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import { DIGEST } from "./supplied-digest-fixtures.ts";

type Send = (method: string, path: string, body?: Json) => Promise<Answer>;

const CALLS = [
  "list",
  "head",
  "topics",
  "paste",
  "batch",
  "replacePage",
  "pasteWithDigest",
  "batchWithDigest",
  "digest",
  "delete",
] as const;

type Call = (typeof CALLS)[number];

const OWNER_STATUS = {
  list: 200,
  head: 200,
  topics: 200,
  paste: 201,
  batch: 200,
  replacePage: 200,
  pasteWithDigest: 201,
  batchWithDigest: 200,
  digest: 200,
  delete: 204,
} as const satisfies Record<Call, number>;

const READ: ReadonlyArray<Call> = ["list", "head", "topics"];

const ADD: ReadonlyArray<Call> = ["paste", "batch"];

const ALL = ["read", "add", "digest", "delete"];

const TOKENS: ReadonlyArray<{
  readonly scopes: Array<string>;
  readonly allowed: ReadonlyArray<Call>;
}> = [
  { scopes: ["read", "add"], allowed: [...READ, ...ADD] },
  { scopes: ["read"], allowed: READ },
  { scopes: ["add"], allowed: ADD },
  { scopes: ["read", "digest"], allowed: [...READ, "digest"] },
  { scopes: ["read", "delete"], allowed: [...READ, "delete"] },
  {
    scopes: ["read", "add", "digest"],
    allowed: CALLS.filter((call) => call !== "delete" && call !== "replacePage"),
  },
  { scopes: ALL, allowed: CALLS },
];

const link = (tag: string): string => `https://x.com/someone/status/${tag}`;

async function callsOf(instance: Instance, send: Send, tag: string) {
  const saved = async (suffix: string) =>
    (
      await instance.read("POST", "/api/items", SavedItemResponseSchema, {
        url: link(tag + suffix),
      })
    ).item.id;

  const [kept, gone] = await Promise.all([saved("1"), saved("2")]);
  const cursor = { name: `cursor${tag}`, cursor: "1" };

  const url = `https://example.com/page-${tag}`;
  await paste(instance, tag, { url, title: "Stored page" });
  const replacement = await send("POST", "/api/items", {
    url,
    page: { title: "Revised page", markdown: "Revised text." },
  });

  const [list, head, topics, added, batch, addedWithDigest, batchWithDigest, digest, del] =
    await Promise.all([
      send("GET", "/api/items"),
      send("HEAD", "/api/items"),
      send("GET", "/api/topics"),
      send("POST", "/api/items", { url: link(`${tag}3`) }),
      send("POST", "/api/items/batch", { links: [{ url: link(`${tag}4`) }], import: cursor }),
      send("POST", "/api/items", { url: link(`${tag}5`), digest: DIGEST }),
      send("POST", "/api/items/batch", {
        links: [{ url: link(`${tag}6`) }, { url: link(`${tag}7`), digest: DIGEST }],
        import: { ...cursor, name: `digest${tag}` },
      }),
      send("POST", `/api/items/${String(kept)}/digest`),
      send("DELETE", `/api/items/${String(gone)}`),
    ]);

  return {
    statuses: {
      list: list.status,
      head: head.status,
      topics: topics.status,
      paste: added.status,
      batch: batch.status,
      replacePage: replacement.status,
      pasteWithDigest: addedWithDigest.status,
      batchWithDigest: batchWithDigest.status,
      digest: digest.status,
      delete: del.status,
    } satisfies Record<Call, number>,
    saves: [
      [added.status, [`${tag}3`]],
      [batch.status, [`${tag}4`]],
      [addedWithDigest.status, [`${tag}5`]],
      [batchWithDigest.status, [`${tag}6`, `${tag}7`]],
    ] as const,
  };
}

describe("an agent token calls only what its scopes allow", () => {
  let instance: Instance;

  const stored = async (url: string) =>
    (
      await instance.read(
        "GET",
        `/api/items?url=${encodeURIComponent(link(url))}`,
        ItemReadResponseSchema,
      )
    ).items.length;

  const tokenCases = ({ scopes, allowed }: (typeof TOKENS)[number], index: number): void => {
    it(`gives a token with ${scopes?.join(" and ") ?? "no scopes in its request"} exactly the calls those scopes cover, and a refused call stores nothing`, async () => {
      const { value } = await createAgentToken(instance, `token ${String(index)}`, { scopes });

      const { statuses, saves } = await callsOf(
        instance,
        (...call) => instance.sendWithToken(value, ...call),
        `30${String(index)}`,
      );

      assert.deepEqual(
        CALLS.map((call) => statuses[call]),
        CALLS.map((call) => (allowed.includes(call) ? OWNER_STATUS[call] : 403)),
      );

      assert.deepEqual(
        await Promise.all(saves.map(([, urls]) => Promise.all(urls.map((url) => stored(url))))),
        saves.map(([status, urls]) => urls.map(() => (status === 403 ? 0 : 1))),
      );

      assert.equal(
        (await instance.send("GET", `/api/imports/digest30${String(index)}`)).status,
        statuses.batchWithDigest === 403 ? 404 : 200,
      );
    });
  };

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await saveProvider(instance);
  });

  afterAll(() => instance.close());

  for (const [index, row] of TOKENS.entries()) tokenCases(row, index);

  it("refuses an empty or unknown scope list when creating a token, and lists each token's scopes", async () => {
    const bad = await Promise.all(
      [[], ["read", "admin"]].map((scopes) =>
        instance.send("POST", "/api/tokens", { name: "refused", scopes }),
      ),
    );

    assert.deepEqual(
      bad.map(({ status }) => status),
      [400, 400],
    );

    await createAgentToken(instance, "listed default");
    await createAgentToken(instance, "listed two", { scopes: ["read", "delete"] });
    await createAgentToken(instance, "listed digest", { scopes: ["digest"] });

    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);

    assert.deepEqual(
      ["listed default", "listed two", "listed digest"].map(
        (name) => tokens.find((each) => each.name === name)?.scopes,
      ),
      [["read", "add"], ["read", "delete"], ["digest"]],
    );
  });
});

describe("a token with stored scopes that the instance does not know", () => {
  let instance: Instance;

  const store = (id: number, scopes: string): void => {
    instance.database.exec("update agent_tokens set scopes = ? where id = ?", scopes, id);
  };

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("keeps its other scopes when it was made with the Reddit scope of an older version", async () => {
    const { id, value } = await createAgentToken(instance, "older version", { scopes: ["read"] });

    store(id, JSON.stringify(["read", "reddit"]));

    assert.equal((await instance.sendWithToken(value, "GET", "/api/items")).status, 200);
    assert.equal((await instance.sendWithToken(value, "POST", "/api/items", {})).status, 403);

    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);

    assert.deepEqual(tokens.find((each) => each.id === id)?.scopes, ["read"]);
  });

  it("lists its scopes as unreadable, and each call answers the 403 of a token that lacks the scope", async () => {
    const lacking = await createAgentToken(instance, "lacks read", { scopes: ["add"] });
    const expected = await instance.sendWithToken(lacking.value, "GET", "/api/items");

    assert.equal(expected.status, 403);

    const stored = [JSON.stringify({ read: true }), JSON.stringify(["read", "admin"]), "["];

    const unreadable = await Promise.all(
      stored.map((scopes, index) =>
        createAgentToken(instance, `unreadable scopes ${String(index)}`).then((token) => {
          store(token.id, scopes);

          return token;
        }),
      ),
    );

    const answers = await Promise.all(
      unreadable.map(({ value }) => instance.sendWithToken(value, "GET", "/api/items")),
    );

    assert.deepEqual(answers, [expected, expected, expected]);

    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);

    assert.deepEqual(
      unreadable.map(({ id }) => tokens.find((each) => each.id === id)?.scopes),
      [UNREADABLE_SCOPES, UNREADABLE_SCOPES, UNREADABLE_SCOPES],
    );
  });
});
