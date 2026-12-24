import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { attemptCreation } from "../web/src/creation-attempt.ts";
import { useTokenSection } from "../web/src/use-tokens.ts";
import { behind, drawnHook } from "./hook-page.ts";
import { drawn, reactPage } from "./react-page.ts";

async function made(name: string) {
  const result = await attemptCreation(
    "/api/tokens",
    { name, scopes: ["read"] },
    CreatedTokenResponseSchema,
  );

  if (result.kind !== "created") throw new Error("the token was not created");

  return result.made;
}

describe("the token section", () => {
  const page = reactPage();

  async function section(t: TestContext) {
    const { instance, swap } = await behind(t);
    const drawnSection = await drawnHook(page, () => useTokenSection({ kind: "ready", view: [] }));

    t.after(drawnSection.close);

    return { instance, swap, ...drawnSection };
  }

  it("marks the row that a lost answer left, until the next creation starts", async (t) => {
    const { form } = await section(t);

    form().attempt.begin({ name: "Reader", scopes: ["read"] });
    await made("Reader");
    form().attempt.lost();
    form().reread();
    await drawn();
    await drawn();

    const [row] = form().tokens;

    assert.ok(row);
    assert.deepEqual([...form().attempt.marked], [row.id]);
    form().attempt.begin({ name: "Reader", scopes: ["read"] });
    await drawn();
    assert.deepEqual([...form().attempt.marked], []);
  });

  it("drops a list read that started before a creation, or before a revoke", async (t) => {
    const { form, instance, swap } = await section(t);
    const held = Promise.withResolvers<void>();

    swap(async (path, init) => {
      const answer = await instance.request(path, init);

      if (path === "/api/tokens" && (init.method ?? "GET") === "GET") await held.promise;

      return answer;
    });
    form().reread();
    await drawn();

    const { token, value } = await made("Second");

    form().created(token, value);
    held.resolve();
    await drawn();
    await drawn();
    assert.deepEqual(
      form().tokens.map(({ id }) => id),
      [token.id],
    );

    const again = Promise.withResolvers<void>();

    swap(async (path, init) => {
      const answer = await instance.request(path, init);

      if (path === "/api/tokens" && (init.method ?? "GET") === "GET") await again.promise;

      return answer;
    });
    form().reread();
    await drawn();
    form().revoked(token.id);
    again.resolve();
    await drawn();
    await drawn();
    assert.deepEqual(form().tokens, []);
  });

  it("tells a Revoke all that the list changed while it read the list", async (t) => {
    const { form, instance, swap } = await section(t);
    const reading = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();

    await made("First");
    form().reread();
    await drawn();
    await drawn();
    assert.equal(form().tokens.length, 1);
    swap(async (path, init) => {
      const answer = await instance.request(path, init);

      if (path === "/api/tokens" && (init.method ?? "GET") === "GET") {
        reading.resolve();
        await held.promise;
      }

      return answer;
    });

    const run = form().bulk.run();

    await reading.promise;

    const second = await made("Second");

    form().created(second.token, second.value);
    held.resolve();
    assert.equal(await run, "changed");
    await drawn();
    assert.equal(form().bulk.done, false);
    assert.ok(form().tokens.some(({ id }) => id === second.token.id));
  });

  it("shows one value and closes it when its token is revoked", async (t) => {
    const { form } = await section(t);
    const { token, value } = await made("First");

    form().created(token, value);
    await drawn();
    assert.equal(form().reveal.revealed?.value, value);
    form().revoked(token.id + 100);
    await drawn();
    assert.equal(form().reveal.revealed?.value, value);
    form().revoked(token.id);
    await drawn();
    assert.equal(form().reveal.revealed, null);
    assert.equal(form().reveal.refocus, true);
  });

  it("closes the value when a Revoke all no longer holds its token", async (t) => {
    const { form, instance } = await section(t);
    const { token, value } = await made("First");

    form().created(token, value);
    await drawn();
    assert.equal((await instance.send("DELETE", `/api/tokens/${String(token.id)}`)).status, 204);
    await made("Second");
    await form().bulk.run();
    await drawn();
    assert.equal(form().reveal.revealed, null);
  });

  it("keeps the value when a Revoke all is not confirmed and still holds its token", async (t) => {
    const { form, instance, swap } = await section(t);
    const { token, value } = await made("First");

    form().created(token, value);
    await drawn();
    swap((path, init) =>
      init.method === "DELETE" && path === "/api/tokens"
        ? Promise.reject(new TypeError("the answer was lost"))
        : instance.request(path, init),
    );
    await assert.rejects(form().bulk.run());
    await drawn();
    assert.equal(form().reveal.revealed?.value, value);
  });
});
