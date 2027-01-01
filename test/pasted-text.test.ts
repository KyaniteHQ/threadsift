import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { PASTED_TEXT_BYTES } from "../src/core/contract/pasted-text-contract.ts";
import { fakeAnswer } from "../tools/sample-instance/fake-claude.ts";
import { exportedZip, savedNote } from "./export-restore-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import { jobLoopIdle, saveProvider, until } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { outsideServer } from "./outside-server.ts";
import { opens } from "./reading-fixtures.ts";
import { redditAddressOf, redditItem } from "./reddit-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";

const FIRST =
  "# The  kestrel\n[1]: https://example.org/source\n~~x~~ List<String> holds for a week.\n12 points\nReply";

const PASSAGE = "kestrel\n[1]: https://example.org/source\n~~x~~ List<String>";

const SECOND = `Edit, after nine  days: the ${PASSAGE}`;

const ANSWER = {
  title: "About the pasted text",
  topic: "Light",
  tags: ["lantern"],
  language: "en",
  keyPoints: ["It holds its charge."],
  fromComments: [],
};

const REDDIT_ANSWER = { title: "A thread", author_name: "ada", html: "" };

describe("the text of a Reddit Item that the owner pastes by hand", () => {
  let instance: Instance;
  let model: Listening;
  let reddit: Awaited<ReturnType<typeof outsideServer>>;
  let titleAsked: PromiseWithResolvers<null>;
  let titleAnswered: Promise<null>;
  let answers: (prompt: string) => Promise<object> | object;

  beforeEach(async () => {
    titleAnswered = Promise.resolve(null);
    answers = () => fakeAnswer(ANSWER);
    model = await fakeModel((prompt) => answers(prompt));
    titleAsked = Promise.withResolvers<null>();
    reddit = await outsideServer(async () => {
      titleAsked.resolve(null);
      await titleAnswered;

      return Response.json(REDDIT_ANSWER);
    });
    instance = await Instance.start({ fakeAiAddress: model.url });
    await instance.setUp();
    await saveProvider(instance);
    vi.spyOn(instance.core.network, "get").mockImplementation(reddit.network.get);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await instance.close();
    await Promise.all([model.stop(), reddit.stop()]);
  });

  const settled = async (id: string) => {
    assert.equal(
      (await instance.send("POST", "/api/v1/items", { url: redditAddressOf(id) })).status,
      201,
    );

    return (await instance.settledItem(1)).id;
  };

  const sent = async (id: number, text: string | null, revision?: number) => {
    const read = revision ?? (await instance.detail(id)).revision;
    const path = `/api/items/${String(id)}/text`;

    return instance.send("PUT", path, { text, revision: read });
  };

  const stores = async (id: number, text: string | null) => {
    const { status, body } = await sent(id, text);

    assert.equal(status, 200, body);
  };

  const digested = (id: number, title: string) =>
    until(
      `the Digest is ${title}`,
      async () => (await instance.detail(id)).digestTitle,
      (shown) => shown === title,
    );

  const found = async (word: string) =>
    (await instance.read("GET", `/api/v1/items?q=${word}`, ItemListResponseSchema)).items.length;

  it("stays when the title of the post arrives after it", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    titleAnswered = promise;

    const id = redditItem(instance, "late");

    assert.equal(
      (await instance.send("POST", "/api/v1/items", { url: redditAddressOf("late") })).status,
      200,
    );

    await titleAsked.promise;
    await stores(id, FIRST);
    resolve(null);
    await until(
      "the title arrived",
      () => instance.detail(id),
      ({ title }) => title === "A thread",
    );
    await digested(id, ANSWER.title);

    const { postText, community, status } = await instance.detail(id);

    assert.deepEqual([postText, community, status], [FIRST, null, "ready"]);
    assert.equal(await found("kestrel"), 1);

    const { items } = await instance.read("GET", "/api/v1/items", ItemListResponseSchema);

    assert.equal(items[0]?.excerpt, FIRST);
  });

  it("takes one of two texts that two tabs send for the same Item at the same time", async () => {
    const id = await settled("raced");
    const { revision } = await instance.detail(id);
    const answered = await Promise.all([sent(id, FIRST, revision), sent(id, SECOND, revision)]);

    assert.deepEqual(new Set(answered.map(({ status }) => status)), new Set([200, 409]));
    assert.equal((await instance.detail(id)).postText, answered[0].status === 200 ? FIRST : SECOND);
  });

  it("is never changed or described by an answer about the text before it", async () => {
    const held: Array<() => void> = [];

    answers = (prompt) =>
      prompt.includes("nine  days")
        ? fakeAnswer(ANSWER)
        : new Promise((resolve) => {
            held.push(() => {
              resolve(fakeAnswer({ ...ANSWER, title: "About the old text" }));
            });
          });

    const waits = (times: number) =>
      until(
        "the model was asked",
        () => held.length,
        (asked) => asked === times,
      );
    const id = await settled("edited");

    await stores(id, FIRST);
    await waits(1);
    await stores(id, SECOND);
    held[0]?.();
    await digested(id, ANSWER.title);
    await jobLoopIdle(instance);
    assert.equal((await instance.detail(id)).digestTitle, ANSWER.title);

    await stores(id, FIRST);
    assert.equal((await instance.detail(id)).digest, null);
    assert.equal(await found("pasted"), 0);
    await waits(2);
    await stores(id, null);
    held[1]?.();
    await jobLoopIdle(instance);

    const { postText, digest, digestOutcome, title, linkOnly } = await instance.detail(id);

    assert.deepEqual(
      { postText, digest, digestOutcome, title, linkOnly },
      { postText: null, digest: null, digestOutcome: "none", title: "A thread", linkOnly: true },
    );
    assert.equal(instance.database.rowCount("digests"), 0);
    assert.deepEqual(
      [await found("kestrel"), await found("thread"), await found("ada")],
      [0, 1, 1],
    );
  });

  it("answers 200 to the same text again and 409 to another one when the Item changed meanwhile", async () => {
    const id = await settled("again");
    const { revision } = await instance.detail(id);

    assert.equal((await sent(id, null, 0)).status, 200);
    assert.equal((await sent(id, FIRST, revision)).status, 200);
    await digested(id, ANSWER.title);

    const before = await instance.detail(id);

    assert.equal((await sent(id, FIRST, revision)).status, 200);
    assert.equal((await sent(id, SECOND, revision)).status, 409);
    assert.equal((await sent(id, null, revision)).status, 409);
    assert.deepEqual(await instance.detail(id), before);
    assert.equal(instance.database.rowCount("jobs", "kind = 'digest'"), 1);
  });

  it("is refused for another Source, without words or over its limit of bytes, and kept whole up to it", async () => {
    const id = await settled("limits");
    const most = "é".repeat(PASTED_TEXT_BYTES / 2);

    assert.equal((await sent(id, " \n")).status, 400);
    assert.equal((await sent(id, `${most}.`)).status, 400);
    await stores(id, most);
    assert.equal((await instance.detail(id)).postText, most);

    instance.database.exec("update items set source = 'other', kind = 'link' where id = ?", id);
    assert.equal((await sent(id, SECOND)).status, 400);
    assert.equal((await instance.detail(id)).postText, most);
  });

  it("reaches the AI whole when it holds a NUL", async () => {
    const prompts: Array<string> = [];

    answers = (prompt) => {
      prompts.push(prompt);

      return fakeAnswer(ANSWER);
    };

    const id = await settled("nul");

    await stores(id, "Before the zero.\0 After it.");
    await digested(id, ANSWER.title);
    assert.ok(prompts.some((prompt) => prompt.includes("Before the zero. After it.")));
  });

  it("keeps the Note and the mark of an opened Item, moves a Highlight with an edit, and comes back with them from an Export", async (t) => {
    const id = await settled("kept");

    await stores(id, FIRST);
    await digested(id, ANSWER.title);

    assert.equal(
      (
        await instance.send("POST", `/api/items/${String(id)}/highlights`, {
          target: { kind: "post" },
          revision: 1,
          selector: selectorIn(FIRST, PASSAGE),
        })
      ).status,
      201,
    );
    await savedNote(instance, id, "Mine");
    await opens(instance, id);
    await stores(id, SECOND);
    await digested(id, ANSWER.title);

    const { postText, highlights, note, opened } = await instance.detail(id);
    const [highlight] = highlights.items;

    assert.deepEqual([postText, note.body, opened], [SECOND, "Mine", true]);
    assert.ok(highlight?.status === "attached");
    assert.equal(highlight.start, SECOND.indexOf(PASSAGE));

    const target = await fresh(t);

    await restoredVersion(target, await exportedZip(instance));

    const restored = await target.detail(id);

    assert.deepEqual(
      [restored.postText, restored.note.body, restored.opened, restored.highlights.items],
      [SECOND, "Mine", true, highlights.items],
    );

    instance.database.exec(
      "insert into highlights (item_id, comment_id, exact, prefix, suffix, hint, created_at, status, start) values (?, 'c1', 'a reply', '', '', 0, 1, 'gone', null)",
      id,
    );
    instance.database.exec(
      "insert into media (item_id, role, source_url, position, outcome, alt) values (?, 'photo', 'made:codex', 1000, 'failed', '')",
      id,
    );
    await stores(id, null);
    assert.equal(instance.database.rowCount("media"), 0);

    const removed = await instance.detail(id);

    assert.deepEqual(
      [
        removed.highlights.items.map(({ selector }) => selector.exact),
        removed.note.body,
        removed.opened,
      ],
      [["a reply"], "Mine", true],
    );
    assert.equal(await found("kestrel"), 0);
  });
});
