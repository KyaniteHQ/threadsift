import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { drawn, reactPage } from "./react-page.ts";
import { drawnSection, heldReads, made } from "./token-fixture.ts";
import { until } from "./until.ts";

const sorted = (list: ReadonlyArray<number>) => list.toSorted((a, b) => a - b);

const ids = (tokens: ReadonlyArray<{ readonly id: number }>) => tokens.map(({ id }) => id);

describe("a read of the token list that a later write or read overtook", () => {
  const page = reactPage();

  async function held(t: Parameters<typeof drawnSection>[1]) {
    const section = await drawnSection(page, t);

    return { ...section, ...heldReads(section.instance, section.swap) };
  }

  it("is read again when a creation came after it started, and never shows the earlier list", async (t) => {
    const { form, reads } = await held(t);

    form().reread();
    await until(() => reads.length === 1);

    const second = await made("Second");

    form().created(second.token, second.value);

    const third = await made("Third");

    reads[0]?.();
    await until(() => reads.length === 2);
    await drawn();
    assert.deepEqual(ids(form().tokens), [second.token.id]);
    reads[1]?.();
    await until(() => ids(form().tokens).includes(third.token.id));
    assert.deepEqual(sorted(ids(form().tokens)), sorted([second.token.id, third.token.id]));
    assert.equal(form().reveal.revealed?.value, second.value);
  });

  it("is read again when a revoke came after it started, and keeps the row the Instance holds", async (t) => {
    const { form, instance, reads, state } = await held(t);
    const first = await made("First");

    state.holding = false;
    form().reread();
    await until(() => ids(form().tokens).length === 1);
    state.holding = true;
    form().attempt.begin({ name: "Second", scopes: ["read"] });

    const second = await made("Second");

    form().attempt.lost();
    form().reread();
    await until(() => reads.length === 1);
    assert.equal(
      (await instance.send("DELETE", `/api/tokens/${String(first.token.id)}`)).status,
      204,
    );
    form().revoked(first.token.id);
    reads[0]?.();
    await until(() => reads.length === 2);
    reads[1]?.();
    await until(() => ids(form().tokens).join() === String(second.token.id));
    assert.deepEqual([...form().attempt.marked], [second.token.id]);
  });

  it("is read again when a change of a token came after it started", async (t) => {
    const { form, reads, state } = await held(t);
    const first = await made("First");

    state.holding = false;
    form().reread();
    await until(() => ids(form().tokens).length === 1);
    state.holding = true;
    form().reread();
    await until(() => reads.length === 1);
    form().replace({ ...first.token, name: "Renamed" });
    reads[0]?.();
    await until(() => reads.length === 2);
    reads[1]?.();
    await until(() => form().tokens[0]?.name === first.token.name);
  });

  it("is overtaken by a read that started later, whichever answers first", async (t) => {
    const { form, reads } = await held(t);

    form().reread();
    await until(() => reads.length === 1);

    const second = await made("Second");

    form().reread();
    await until(() => reads.length === 2);
    reads[1]?.();
    await until(() => ids(form().tokens).join() === String(second.token.id));
    reads[0]?.();
    await drawn();
    await drawn();
    assert.deepEqual(ids(form().tokens), [second.token.id]);
  });

  it("is read again when a creation came after the later read that it took its list from answered", async (t) => {
    const { form, reads } = await held(t);

    form().reread();
    await until(() => reads.length === 1);
    form().reread();
    await until(() => reads.length === 2);
    reads[1]?.();
    await drawn();

    const second = await made("Second");

    form().created(second.token, second.value);

    const third = await made("Third");

    reads[0]?.();
    await until(() => reads.length === 3);
    reads[2]?.();
    await until(() => ids(form().tokens).includes(third.token.id));
    assert.deepEqual(sorted(ids(form().tokens)), sorted([second.token.id, third.token.id]));
    assert.equal(form().reveal.revealed?.value, second.value);
  });

  it("leaves a token once in the list when a read showed it before its creation answered", async (t) => {
    const { form, state } = await held(t);

    state.holding = false;

    const second = await made("Second");

    form().reread();
    await until(() => ids(form().tokens).length === 1);
    form().created(second.token, second.value);
    await drawn();
    assert.deepEqual(ids(form().tokens), [second.token.id]);
    assert.equal(form().reveal.revealed?.value, second.value);
  });

  it("neither adds the row nor shows the value when the token was revoked before its creation answered", async (t) => {
    const { form, instance, state } = await held(t);

    state.holding = false;

    const second = await made("Second");

    form().reread();
    await until(() => ids(form().tokens).length === 1);
    assert.equal(
      (await instance.send("DELETE", `/api/tokens/${String(second.token.id)}`)).status,
      204,
    );
    form().revoked(second.token.id);
    form().created(second.token, second.value);
    await drawn();
    assert.deepEqual(ids(form().tokens), []);
    assert.equal(form().reveal.revealed, null);
  });

  it("keeps the row the list holds when a change of the token came before its creation answered", async (t) => {
    const { form, state } = await held(t);

    state.holding = false;

    const second = await made("Second");

    form().reread();
    await until(() => ids(form().tokens).length === 1);
    form().replace({ ...second.token, name: "Renamed" });
    form().created(second.token, second.value);
    await drawn();
    assert.deepEqual(
      form().tokens.map(({ name }) => name),
      ["Renamed"],
    );
    assert.equal(form().reveal.revealed?.value, second.value);
  });

  it("leaves a Revoke all with the rows the Instance holds when a creation came during it", async (t) => {
    const { form, reads, state } = await held(t);

    await made("First");
    state.holding = false;
    form().reread();
    await until(() => form().tokens.length === 1);
    state.holding = true;

    const run = form().bulk.run();

    await until(() => reads.length === 1);

    const second = await made("Second");

    form().created(second.token, second.value);
    reads[0]?.();
    await until(() => reads.length === 2);
    reads[1]?.();
    await run;
    await drawn();
    assert.deepEqual(ids(form().tokens), [second.token.id]);
  });

  it("closes the shown value when the list it brings no longer holds its token", async (t) => {
    const { form, instance, state } = await held(t);
    const first = await made("First");

    state.holding = false;
    form().created(first.token, first.value);
    await drawn();
    assert.equal(form().reveal.revealed?.value, first.value);
    assert.equal(
      (await instance.send("DELETE", `/api/tokens/${String(first.token.id)}`)).status,
      204,
    );
    form().reread();
    await until(() => form().reveal.revealed === null);
    assert.deepEqual(form().tokens, []);
  });
});
