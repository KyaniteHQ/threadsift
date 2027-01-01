import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SelectorMismatchSchema } from "../src/core/contract/highlight-contract.ts";
import { ItemDetailResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { NoteConflictSchema, NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { createAgentToken } from "./agent-token.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

describe("a Note is saved against the revision the owner loaded, and a save of a stale revision is refused with the current Note", () => {
  let instance: Instance;
  let itemId: number;
  let pasted = 0;

  const freshItem = () => {
    pasted += 1;

    return paste(instance, `note-${String(pasted)}`, { title: "With a note", noDigest: true });
  };

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await freshItem();
  });

  afterAll(() => instance.close());

  const put = (id: number, body: string, revision: number) =>
    instance.send("PUT", `/api/items/${String(id)}/note`, { body, revision });

  const noteOf = async (id = itemId) => (await instance.detail(id)).note;

  it("refuses a save of an old revision with 409, the current Note, and nothing written, then replaces the Note when the text is sent again with the revision the refusal named", async () => {
    const id = await freshItem();

    assert.equal((await put(id, "first text", 0)).status, 200);
    assert.equal((await put(id, "second text", 1)).status, 200);

    const stale = await put(id, "the owner's text", 1);

    assert.equal(stale.status, 409);

    const { note } = NoteConflictSchema.parse(JSON.parse(stale.body));

    assert.deepEqual(note, { body: "second text", revision: 2 });
    assert.deepEqual(await noteOf(id), { body: "second text", revision: 2 });

    const retried = await put(id, "the owner's text", note.revision);

    assert.equal(retried.status, 200);
    assert.deepEqual(await noteOf(id), { body: "the owner's text", revision: 3 });

    const older = await put(id, "text from a page two revisions behind", 1);

    assert.equal(older.status, 409);
    assert.deepEqual(NoteConflictSchema.parse(JSON.parse(older.body)).note, {
      body: "the owner's text",
      revision: 3,
    });
    assert.deepEqual(await noteOf(id), { body: "the owner's text", revision: 3 });
  });

  it("clears the Note with an empty or whitespace-only body, and advances the revision", async () => {
    const id = await freshItem();

    assert.equal((await put(id, "text to clear", 0)).status, 200);

    const cleared = await put(id, " \n\t ", 1);

    assert.equal(cleared.status, 200);
    assert.deepEqual(NoteResponseSchema.parse(JSON.parse(cleared.body)), {
      note: { body: null, revision: 2 },
      itemRevision: (await instance.detail(id)).revision,
    });
    assert.deepEqual(await noteOf(id), { body: null, revision: 2 });
  });

  it("is closed to an agent token, which reads the Note with the Item", async () => {
    const token = await createAgentToken(instance, "all scopes", {
      scopes: ["read", "add", "change", "delete"],
    });

    const { revision } = await noteOf();
    const owned = await put(itemId, "A Note the agent reads", revision);

    assert.equal(owned.status, 200);

    const write = await instance.sendWithToken(
      token.value,
      "PUT",
      `/api/items/${String(itemId)}/note`,
      { body: "from a token", revision: revision + 1 },
    );
    const read = await instance.sendWithToken(
      token.value,
      "GET",
      `/api/v1/items/${String(itemId)}`,
    );

    assert.equal(write.status, 403);
    assert.equal(read.status, 200);
    assert.deepEqual(ItemDetailResponseSchema.parse(JSON.parse(read.body)).item.note, {
      body: "A Note the agent reads",
      revision: revision + 1,
    });
  });
});

describe("a Highlight is saved against the revision of the text the Reader loaded", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("accepts one from a Reader that loaded the text before the same page was pasted again", async () => {
    const passage = "The passage the Reader keeps in view.";
    const page = {
      title: "Pasted twice",
      postText: `A sentence that comes before the passage. ${passage} A sentence that comes after it.`,
      noDigest: true,
    };
    const id = await paste(instance, "pasted-twice", page);
    const loaded = await instance.detail(id);
    const revision = loaded.highlights.revisions.post;

    await paste(instance, "pasted-twice", page);

    const highlight = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
      target: { kind: "post" },
      revision,
      selector: selectorIn(loaded.postText ?? "", passage),
    });

    assert.equal(highlight.status, 201);
    assert.equal((await instance.detail(id)).highlights.revisions.post, revision);
  });

  it("refuses one whose words are not at its place in the text, and stores nothing", async () => {
    const passage = "The passage the Reader shows.";
    const id = await paste(instance, "misplaced", {
      title: "Misplaced",
      postText: passage,
      noDigest: true,
    });
    const { postText, highlights } = await instance.detail(id);
    const refused = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
      target: { kind: "post" },
      revision: highlights.revisions.post,
      selector: { ...selectorIn(postText ?? "", passage), exact: "Words that are nowhere in it." },
    });

    assert.equal(refused.status, 400);
    assert.ok(SelectorMismatchSchema.safeParse(JSON.parse(refused.body)).success);
    assert.deepEqual((await instance.detail(id)).highlights.items, []);
  });
});
