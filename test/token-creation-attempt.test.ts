import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import type { Token } from "../src/core/contract/access-wire.ts";
import { fetchTokens } from "../web/src/access-api.ts";
import { createBotToken } from "../web/src/bot-update-api.ts";
import { attemptCreation } from "../web/src/creation-attempt.ts";
import { markedIds } from "../web/src/token-marks.ts";
import { behind, instanceBehind } from "./hook-page.ts";

const create = (name: string, scopes: ReadonlyArray<string> = ["read"]) =>
  attemptCreation("/api/tokens", { name, scopes }, CreatedTokenResponseSchema);

describe("the answer to the creation of a token", () => {
  it("is created when the Instance answers with the value", async (t) => {
    await instanceBehind(t);

    const made = await create("Reader");

    assert.equal(made.kind, "created");
    assert.equal(made.kind === "created" ? made.made.token.name : "", "Reader");
  });

  it("is refused when the Instance answers with a refusal", async (t) => {
    await instanceBehind(t);

    assert.deepEqual(await create(""), { kind: "refused" });
    assert.equal((await fetchTokens()).length, 0);
  });

  it("is unconfirmed when no answer arrives, however the request ended", async (t) => {
    const { swap } = await behind(t);

    swap(() => Promise.reject(new TypeError("the answer was lost")));
    assert.deepEqual(await create("Reader"), { kind: "unconfirmed" });
  });

  it("is unconfirmed when a gateway answers 502 or the body cannot be read", async (t) => {
    const { swap } = await behind(t);

    swap(() => Promise.resolve(new Response("", { status: 502 })));
    assert.deepEqual(await create("Reader"), { kind: "unconfirmed" });
    swap(() => Promise.resolve(new Response("not json")));
    assert.deepEqual(await create("Reader"), { kind: "unconfirmed" });
  });

  it("is told apart the same way for the token of the Threadsift bot", async (t) => {
    const { swap } = await behind(t);

    assert.equal((await createBotToken(false)).kind, "created");
    swap(() => Promise.reject(new TypeError("the answer was lost")));
    assert.deepEqual(await createBotToken(false), { kind: "unconfirmed" });
  });
});

const token = (id: number, name: string, scopes: Token["scopes"]): Token => ({
  id,
  name,
  scopes,
  createdAt: 1,
  lastUsedAt: null,
  budget: { kind: "unlimited", added: 0 },
  botInstall: false,
});

describe("the tokens that may come from a failed attempt", () => {
  const attempt = { name: "Reader", scopes: ["add", "read"] as const, before: [1] };

  it("marks a new token with the name and scopes that were sent", () => {
    const list = [token(2, "Reader", ["read", "add"]), token(1, "Reader", ["add", "read"])];

    assert.deepEqual(markedIds(list, attempt), [2]);
  });

  it("leaves out a token that another name, other scopes or unreadable scopes tell apart", () => {
    const list = [
      token(2, "Other", ["add", "read"]),
      token(3, "Reader", ["read"]),
      token(4, "Reader", { kind: "unreadable" }),
    ];

    assert.deepEqual(markedIds(list, attempt), []);
  });

  it("marks nothing without an attempt", () => {
    assert.deepEqual(markedIds([token(2, "Reader", ["read"])], null), []);
  });
});
