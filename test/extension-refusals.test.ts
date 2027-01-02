import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { saveStateOfRefusal } from "../extension/lib/refusal.ts";
import { NotSavedSchema } from "../src/core/contract/save-wire.ts";
import { createAgentToken } from "./agent-token.ts";
import type { AgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { redditAddressOf } from "./reddit-fixtures.ts";
import { answers, instanceBefore, save, waitingLinks } from "./waiting-fixtures.ts";

const ARTICLE = "https://example.com/extension-refusals";

const PAGE = { title: "A page", markdown: "Some text of a page." };

const refusalOf = ({ body }: Readonly<Answer>) => {
  const parsed = NotSavedSchema.safeParse(JSON.parse(body));

  return parsed.success ? parsed.data : null;
};

const savedState = async (answer: Promise<Answer>) => {
  const settled = await answer;

  return saveStateOfRefusal(settled.status, refusalOf(settled)).kind;
};

describe("the Extension reads the kind of a refusal from its code and scope, never from its sentence", () => {
  let instance: Instance;
  let reads: AgentToken;
  let adds: AgentToken;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    reads = await createAgentToken(instance, "reads", { scopes: ["read"] });
    adds = await createAgentToken(instance, "adds", { scopes: ["add"] });
  });

  afterAll(() => instance.close());

  const saveWith = (token: string, body: Json) =>
    instance.sendWithToken(token, "POST", "/api/v1/items", body);

  it("tells apart each refusal of a Save that the Extension shows differently", async () => {
    await paste(instance, "stored", { url: ARTICLE, title: "Stored page" });

    const reddit = redditAddressOf("extension1");

    const states = await Promise.all([
      savedState(saveWith(reads.value, { url: ARTICLE })),
      savedState(saveWith(adds.value, { url: ARTICLE, page: PAGE })),
      savedState(saveWith("tsa_unknown", { url: ARTICLE })),
      savedState(saveWith(adds.value, { url: "http://127.0.0.1:8080/admin" })),
      savedState(instance.send("POST", "/api/v1/items", { url: reddit, page: PAGE })),
      savedState(
        instance.send("POST", "/api/v1/items", {
          url: reddit,
          content: ["[]"],
          fill: true,
        }),
      ),
      savedState(
        instance.send("POST", "/api/v1/items", {
          url: ARTICLE,
          page: { ...PAGE, markdown: "a".repeat(1_000_001) },
        }),
      ),
    ]);

    assert.deepEqual(states, [
      "scope-refused",
      "delete-refused",
      "token-refused",
      "private-link",
      "failed",
      "failed",
      "too-large",
    ]);
  });

  it("blames the token only when the answer names the token or a scope, as a proxy's answer does not", () => {
    const kinds = [
      saveStateOfRefusal(401, null),
      saveStateOfRefusal(403, null),
      saveStateOfRefusal(401, { error: "unauthorized" }),
      saveStateOfRefusal(403, { error: "forbidden" }),
    ].map(({ kind }) => kind);

    assert.deepEqual([...new Set(kinds)], ["access-refused"]);
  });

  it("tells apart a link that Threadsift tries again and one that it keeps without a next try", async (t) => {
    const site = await instanceBefore(t, ["down.test", "missing.test"], (url) =>
      answers(url.includes("missing.test") ? 404 : 502),
    );
    const states = [
      await savedState(save(site.instance, "https://down.test/a")),
      await savedState(save(site.instance, "https://missing.test/a")),
    ];
    const waiting = await waitingLinks(site.instance);

    assert.deepEqual(states, ["waiting", "gone"]);
    assert.deepEqual(
      waiting
        .toSorted((a, b) => a.url.localeCompare(b.url))
        .map(({ url, nextTryAt }) => ({ url, again: nextTryAt !== null })),
      [
        { url: "https://down.test/a", again: true },
        { url: "https://missing.test/a", again: false },
      ],
    );
  });
});
