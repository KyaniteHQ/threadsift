import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { UNKNOWN_TOKEN, lacksScope } from "../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../src/core/contract/agent-token-contract.ts";
import { Instance } from "./instance.ts";
import type { Answer } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { createAgentToken } from "./mcp-client.ts";
import { DIGEST } from "./mcp-fixtures.ts";
import { readerOf, redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";

const ARTICLE = "https://example.com/refusal-kinds";

const PAGE = { title: "A page", markdown: "Some text of a page." };

const scoped = (scope: Scope) => [403, { error: lacksScope(scope), scope }] as const;

const unknownToken = [401, { error: UNKNOWN_TOKEN, code: "unknown-token" }] as const;

const BodySchema = z.looseObject({ error: z.string(), code: z.string().optional() });

const bodyOf = ({ status, body }: Readonly<Answer>) =>
  [status, BodySchema.parse(JSON.parse(body))] as const;

const TooLargeAnswerSchema = z.object({
  content: z.object({
    "application/json": z.object({
      schema: z.object({ properties: z.object({ code: z.object({ enum: z.array(z.string()) }) }) }),
    }),
  }),
});

const DocumentSchema = z.object({
  paths: z.record(
    z.string(),
    z.record(
      z.string(),
      z.object({ responses: z.object({ 413: TooLargeAnswerSchema.optional() }) }),
    ),
  ),
});

describe("a refused Paste and a refused scope check name their kind in the body", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("names the missing scope in `scope` and the unknown token in `code`, and keeps the sentence", async () => {
    const [read, add] = await Promise.all([
      createAgentToken(instance, "reads", ["read"]),
      createAgentToken(instance, "adds", ["add"]),
    ]);

    await paste(instance, "stored", { url: ARTICLE, title: "Stored page" });

    const answers = await Promise.all([
      instance.sendWithToken(read.value, "POST", "/api/items", { url: ARTICLE }),
      instance.sendWithToken(add.value, "POST", "/api/items", { url: ARTICLE, digest: DIGEST }),
      instance.sendWithToken(add.value, "POST", "/api/items", { url: ARTICLE, page: PAGE }),
      instance.sendWithToken(add.value, "GET", "/api/scopes"),
      instance.sendWithToken("tsa_unknown", "POST", "/api/items", { url: ARTICLE }),
      instance.sendWithToken("tsa_unknown", "GET", "/api/scopes"),
    ]);

    assert.deepEqual(
      answers.map((answer) => bodyOf(answer)),
      [
        scoped("add"),
        scoped("digest"),
        scoped("delete"),
        scoped("read"),
        unknownToken,
        unknownToken,
      ],
    );
  });

  it("names a refused host, a kept thread, a thread nobody waits for and a body too large in `code`", async () => {
    const kept = redditAddressOf("kinds1");

    await instance.settledItem(
      await readerOf(() => instance).paste("kinds1", { content: threadOf("kinds1") }),
    );

    const answers = await Promise.all([
      instance.send("POST", "/api/items", { url: "http://127.0.0.1:8080/admin" }),
      instance.send("POST", "/api/items", { url: kept, page: PAGE }),
      instance.send("POST", "/api/items", {
        url: redditAddressOf("kinds2"),
        content: threadOf("kinds2"),
        fill: true,
      }),
      instance.send("POST", "/api/items", {
        url: ARTICLE,
        page: { ...PAGE, markdown: "a".repeat(1_000_001) },
      }),
      instance.send("POST", "/api/items", {
        url: ARTICLE,
        page: { ...PAGE, markdown: "a".repeat(9 * 1024 * 1024) },
      }),
    ]);

    assert.deepEqual(
      answers.map((answer) => bodyOf(answer)).map(([status, body]) => [status, body.code]),
      [
        [400, "refused-host"],
        [409, "thread-kept"],
        [409, "not-waiting"],
        [413, "too-large"],
        [413, "too-large"],
      ],
    );
  });

  it("documents `too-large` among the `code` values of every 413, and answers it to a body over the limit of a route that is not a Paste", async () => {
    const { paths } = await instance.read("GET", "/api/openapi.json", DocumentSchema);
    const documented = Object.values(paths).flatMap((methods) =>
      Object.values(methods).flatMap(({ responses }) => {
        const answer = responses[413];

        return answer === undefined
          ? []
          : [answer.content["application/json"].schema.properties.code.enum];
      }),
    );

    assert.ok(documented.length > 1);
    assert.deepEqual(
      documented.filter((codes) => !codes.includes("too-large")),
      [],
    );

    const [status, body] = bodyOf(
      await instance.send("PUT", "/api/settings/reddit", {
        archiveFill: true,
        filler: "a".repeat(65 * 1024),
      }),
    );

    assert.deepEqual([status, body.code], [413, "too-large"]);
  });
});
