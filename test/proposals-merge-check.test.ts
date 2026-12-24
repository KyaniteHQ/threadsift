import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { z } from "zod";

import { AI_INPUT_BYTES } from "../src/core/contract/ai-contract.ts";
import { utf8Length } from "../src/core/contract/encoding.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";
import { seedProposal } from "./proposal-seed.ts";
import { moveClaimBack, nextSweep } from "./weekly-claim-fixtures.ts";

const TextSchema = z.union([
  z.string(),
  z
    .array(z.object({ text: z.string() }))
    .transform((parts) => parts.map(({ text }) => text).join("")),
]);

const ChatSchema = z.object({ messages: z.array(z.object({ content: TextSchema })) });

const TagsSentSchema = z.object({ tags: z.array(z.object({ id: z.number(), name: z.string() })) });

type TagsSent = z.infer<typeof TagsSentSchema>["tags"];

type Merge = readonly [from: number, into: number];

let instance: Instance;
let model: Listening;
let answer: () => ReadonlyArray<Merge>;
let asked: Array<{ readonly input: string; readonly sent: TagsSent }>;

async function reply(request: Request): Promise<Response> {
  const { messages } = ChatSchema.parse(await request.json());
  const [system, user] = messages.map(({ content }) => content);
  let result: object = { merges: [], disagreements: [] };

  if (system?.startsWith("Find the Tags") === true && user !== undefined) {
    asked.push({ input: user, sent: TagsSentSchema.parse(JSON.parse(user)).tags });
    result = { merges: answer().map(([from, into]) => ({ from, into, reason: "One concept." })) };
  }

  const message = { role: "assistant", content: JSON.stringify(result) };

  return Response.json({
    id: "reply",
    created: 0,
    model: "offline",
    choices: [{ index: 0, message, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });
}

async function startLibrary(): Promise<void> {
  instance = await Instance.start({ secretKey: SECRET_KEY });
  await instance.setUp();
}

async function saveModel(): Promise<void> {
  const saved = await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: `${model.url}/v1`,
    model: "offline",
    key: "not-used",
  });

  assert.equal(saved.status, 200);
}

const tagId = (name: string): number =>
  instance.database.count("select id as n from tags where name = ?", name);

const addTag = (name: string, items: number): void => {
  instance.database.exec("insert into tags (key, name) values (?, ?)", name, name);
  instance.database.exec(
    "insert into item_tags (item_id, tag_id) select id, ? from items order by id limit ?",
    tagId(name),
    items,
  );
};

const tagChecks = () =>
  instance.database.rows(
    z.object({ state: z.string() }),
    "select state from ai_tasks where kind = 'proposals' and state <> 'running' order by id",
  );

const openMerges = () =>
  instance.database
    .rows(
      z.object({ merge: z.string() }),
      `select f.name || ' > ' || i.name as merge from tag_merge_proposals as m
        join proposals as p on p.id = m.proposal_id
        join tags as f on f.id = m.from_tag_id join tags as i on i.id = m.into_tag_id
        where p.state = 'open' order by p.id`,
    )
    .map(({ merge }) => merge);

async function weeklyCheck(): Promise<string> {
  instance.database.exec("update jobs set state = 'done', claim_expires = null");
  moveClaimBack(instance, "proposals");

  const earlier = tagChecks().length;

  await nextSweep(instance);

  const ended = await until(
    "the weekly Tag check",
    () => ({
      checks: tagChecks(),
      open: instance.database.count("select count(*) as n from jobs where state <> 'done'"),
    }),
    (now): now is typeof now => now.checks.length > earlier || now.open === 0,
  );

  return ended.checks.length === earlier ? "not asked" : (ended.checks.at(-1)?.state ?? "");
}

before(async () => {
  model = await listening(reply);
});

after(() => model.stop());

beforeEach(() => {
  asked = [];
  answer = () => [];
});

describe("the weekly Tag check sends the names and checks the merges it gets back", () => {
  const fillers = Array.from({ length: 62 }, (_, index) => `filler ${String(index)}`);

  before(async () => {
    await startLibrary();
    await paste(instance, "one", { title: "One", tags: ["ml", "machine learning", "llm"] });
    await paste(instance, "two", { title: "Two", tags: ["llms", "postgres", "postgresql"] });

    for (const name of fillers) addTag(name, 1);

    await saveModel();
  });

  after(() => instance.close());

  it("sends ids and names, and offers no pair that is open or was rejected", async () => {
    seedProposal(
      instance,
      "tag-merge",
      { fromTagId: tagId("llms"), intoTagId: tagId("llm") },
      { state: "rejected" },
    );
    seedProposal(instance, "tag-merge", {
      fromTagId: tagId("ml"),
      intoTagId: tagId("machine learning"),
    });
    answer = () => [
      [tagId("llm"), tagId("llms")],
      [tagId("machine learning"), tagId("ml")],
      [tagId("postgres"), tagId("postgresql")],
    ];

    assert.equal(await weeklyCheck(), "done");
    assert.deepEqual(openMerges(), ["ml > machine learning", "postgres > postgresql"]);

    const tags = instance.database.rows(
      z.object({ id: z.number(), name: z.string() }),
      "select id, name from tags order by id",
    );

    assert.equal(asked[0]?.input, JSON.stringify({ tags }));
  });

  it("asks again only once a name is new since the last finished check", async () => {
    assert.equal(await weeklyCheck(), "not asked");
    addTag("postgre sql", 1);
    assert.equal(await weeklyCheck(), "done");
    assert.equal(asked.at(-1)?.sent.at(-1)?.name, "postgre sql");
  });

  it("stores nothing from an answer with an unsent id, a chain, a repeated loser, a self merge or over 60 merges", async () => {
    addTag("postgres db", 1);

    const first = tagId("postgres db");
    const second = tagId("postgre sql");
    const third = tagId("postgresql");
    const intoOne = (names: ReadonlyArray<string>) => () =>
      names.map((name): Merge => [tagId(name), tagId("filler 0")]);
    const refused: ReadonlyArray<() => ReadonlyArray<Merge>> = [
      () => [[first, 999_999]],
      () => [
        [first, second],
        [second, third],
      ],
      () => [
        [first, second],
        [first, third],
      ],
      () => [[first, first]],
      intoOne(fillers.slice(1)),
    ];
    const open = openMerges();

    await refused.reduce(async (earlier, merges, index) => {
      await earlier;
      answer = merges;
      assert.equal(await weeklyCheck(), "failed", `answer ${String(index)}`);
    }, Promise.resolve());

    assert.deepEqual(openMerges(), open);

    answer = intoOne(fillers.slice(2));
    assert.equal(await weeklyCheck(), "done");
    assert.equal(openMerges().length, open.length + 60);
  });

  it("stores nothing when a sent name changes before the answer is stored", async () => {
    addTag("pg", 1);

    const open = openMerges();

    answer = () => {
      const merge: Merge = [tagId("pg"), tagId("postgresql")];

      instance.database.exec("update tags set name = 'Filler one' where name = 'filler 1'");

      return [merge];
    };

    assert.equal(await weeklyCheck(), "failed");
    assert.deepEqual(openMerges(), open);
  });
});

const longName = (index: number) => `a long tag name ${String(index).padStart(4, "0")}`;

const usedTwice = (sent: TagsSent) =>
  sent.filter((tag) => tag.name >= longName(400) && tag.name <= longName(499)).length;

describe("a library whose names do not fit one request", () => {
  before(async () => {
    await startLibrary();
    await paste(instance, "one", { title: "One" });
    await paste(instance, "two", { title: "Two" });

    const numbers =
      "with recursive n(i) as (select 0 union all select i + 1 from n where i < 499) select i from n";

    instance.database.exec(
      `insert into tags (key, name) select printf('a long tag name %04d', i), printf('a long tag name %04d', i) from (${numbers})`,
    );
    instance.database.exec(
      "insert into item_tags (item_id, tag_id) select i.id, t.id from items as i join tags as t on i.id = (select min(id) from items) or t.name >= ?",
      longName(400),
    );

    await saveModel();
  });

  after(() => instance.close());

  it("sends the new names first and then the most used ones, as many as fit", async () => {
    assert.equal(await weeklyCheck(), "done");

    const [first] = asked;

    assert.ok(first !== undefined);
    assert.ok(utf8Length(first.input) <= AI_INPUT_BYTES);
    assert.ok(utf8Length(first.input) > AI_INPUT_BYTES - 60);
    assert.equal(usedTwice(first.sent), 100);

    addTag("new and hardly used", 1);
    assert.equal(await weeklyCheck(), "done");

    const second = asked.at(-1)?.sent ?? [];

    assert.equal(second.at(-1)?.name, "new and hardly used");
    assert.equal(usedTwice(second), 100);
    assert.ok(second.length < 500);
  });
});
