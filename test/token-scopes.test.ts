import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { TokenListResponseSchema } from "../src/core/contract/access-wire.ts";
import { UNREADABLE_SCOPES } from "../src/core/contract/agent-token-contract.ts";
import {
  ItemDetailResponseSchema,
  ItemReadResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { NO_AI_ADDRESS, paste, saveProvider } from "./library-fixtures.ts";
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
  "correct",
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
  correct: 200,
  delete: 204,
} as const satisfies Record<Call, number>;

const READ: ReadonlyArray<Call> = ["list", "head", "topics"];

const ADD: ReadonlyArray<Call> = ["paste", "batch"];

const ALL = ["read", "add", "change", "delete"];

const TOKENS: ReadonlyArray<{
  readonly scopes: Array<string>;
  readonly allowed: ReadonlyArray<Call>;
}> = [
  { scopes: ["read", "add"], allowed: [...READ, ...ADD] },
  { scopes: ["read"], allowed: READ },
  { scopes: ["add"], allowed: ADD },
  { scopes: ["change"], allowed: ["correct"] },
  { scopes: ["read", "change"], allowed: [...READ, "digest", "correct"] },
  { scopes: ["read", "delete"], allowed: [...READ, "delete"] },
  {
    scopes: ["read", "add", "change"],
    allowed: CALLS.filter((call) => call !== "delete" && call !== "replacePage"),
  },
  { scopes: ALL, allowed: CALLS },
];

const link = (tag: string): string => `https://x.com/someone/status/${tag}`;

async function callsOf(instance: Instance, send: Send, tag: string) {
  const saved = async (suffix: string) =>
    (
      await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
        url: link(tag + suffix),
      })
    ).item.id;

  const [kept, gone] = await Promise.all([saved("1"), saved("2")]);
  const cursor = { name: `cursor${tag}`, cursor: "1" };

  const url = `https://example.com/page-${tag}`;
  const pasted = await paste(instance, tag, { url, title: "Stored page" });
  const replacement = await send("POST", "/api/v1/items", {
    url,
    page: { title: "Revised page", markdown: "Revised text." },
  });

  const { library, item } = await instance.read(
    "GET",
    `/api/v1/items/${String(pasted)}`,
    ItemDetailResponseSchema,
  );
  const changes = [{ id: pasted, revision: item.revision, topic: tag }];

  const [
    list,
    head,
    topics,
    added,
    batch,
    addedWithDigest,
    batchWithDigest,
    digest,
    corrected,
    del,
  ] = await Promise.all([
    send("GET", "/api/v1/items"),
    send("HEAD", "/api/v1/items"),
    send("GET", "/api/v1/topics"),
    send("POST", "/api/v1/items", { url: link(`${tag}3`) }),
    send("POST", "/api/v1/items/batch", { links: [{ url: link(`${tag}4`) }], import: cursor }),
    send("POST", "/api/v1/items", { url: link(`${tag}5`), digest: DIGEST }),
    send("POST", "/api/v1/items/batch", {
      links: [{ url: link(`${tag}6`) }, { url: link(`${tag}7`), digest: DIGEST }],
      import: { ...cursor, name: `digest${tag}` },
    }),
    send("POST", `/api/v1/items/${String(kept)}/digest`),
    send("PATCH", "/api/v1/items", { library, changes }),
    send("DELETE", `/api/v1/items/${String(gone)}`),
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
      correct: corrected.status,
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
        `/api/v1/items?url=${encodeURIComponent(link(url))}`,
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
    instance = await Instance.start({ fakeAiAddress: NO_AI_ADDRESS });
    await instance.setUp();
    await saveProvider(instance);
  });

  afterAll(() => instance.close());

  for (const [index, row] of TOKENS.entries()) tokenCases(row, index);

  it("shows no Item to a token that may change but not read", async () => {
    const id = await paste(instance, "unread", { title: "A private title" });
    const { value } = await createAgentToken(instance, "change only", { scopes: ["change"] });
    const { status, body } = await instance.sendWithToken(
      value,
      "POST",
      `/api/v1/items/${String(id)}/digest`,
    );

    assert.deepEqual(
      [status, JSON.parse(body)],
      [403, { error: "This agent token lacks the read scope", scope: "read" }],
    );
  });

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
    await createAgentToken(instance, "listed change", { scopes: ["change"] });

    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);

    assert.deepEqual(
      ["listed default", "listed two", "listed change"].map(
        (name) => tokens.find((each) => each.name === name)?.scopes,
      ),
      [["read", "add"], ["read", "delete"], ["change"]],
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

  it("lists its scopes as unreadable, and each call answers the 403 of a token that lacks the scope", async () => {
    const lacking = await createAgentToken(instance, "lacks read", { scopes: ["add"] });
    const expected = await instance.sendWithToken(lacking.value, "GET", "/api/v1/items");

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
      unreadable.map(({ value }) => instance.sendWithToken(value, "GET", "/api/v1/items")),
    );

    assert.deepEqual(answers, [expected, expected, expected]);

    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);

    assert.deepEqual(
      unreadable.map(({ id }) => tokens.find((each) => each.id === id)?.scopes),
      [UNREADABLE_SCOPES, UNREADABLE_SCOPES, UNREADABLE_SCOPES],
    );
  });
});
