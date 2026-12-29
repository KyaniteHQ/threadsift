import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { RefusalSchema, saveStateOfRefusal } from "../extension/lib/refusal.ts";
import { createAgentToken } from "./agent-token.ts";
import type { AgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { readerOf, redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";

const ARTICLE = "https://example.com/extension-refusals";

const PAGE = { title: "A page", markdown: "Some text of a page." };

const refusalOf = ({ body }: Readonly<Answer>) => {
  const parsed = RefusalSchema.safeParse(JSON.parse(body));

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
    instance.sendWithToken(token, "POST", "/api/items", body);

  it("tells apart each refusal of a Save that the Extension shows differently", async () => {
    await paste(instance, "stored", { url: ARTICLE, title: "Stored page" });

    const kept = redditAddressOf("extension1");

    await instance.settledItem(
      await readerOf(() => instance).paste("extension1", { content: threadOf("extension1") }),
    );

    const states = await Promise.all([
      savedState(saveWith(reads.value, { url: ARTICLE })),
      savedState(saveWith(adds.value, { url: ARTICLE, page: PAGE })),
      savedState(saveWith("tsa_unknown", { url: ARTICLE })),
      savedState(saveWith(adds.value, { url: "http://127.0.0.1:8080/admin" })),
      savedState(instance.send("POST", "/api/items", { url: kept, page: PAGE })),
      savedState(
        instance.send("POST", "/api/items", {
          url: redditAddressOf("extension2"),
          content: threadOf("extension2"),
          fill: true,
        }),
      ),
      savedState(
        instance.send("POST", "/api/items", {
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
      "thread-kept",
      "failed",
      "too-large",
    ]);
  });
});
