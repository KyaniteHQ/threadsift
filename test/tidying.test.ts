import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { giveBackRunning, runJob } from "../src/core/compose/jobs.ts";
import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { digestWithdrawn } from "../src/core/digest-state/digest-withdraw.ts";
import { commit } from "../src/core/library-hold/change.ts";
import { deleteItem } from "./library-fixtures.ts";
import { holdLibrary } from "./restore-fixtures.ts";
import { tidiedLibrary } from "./tidying-fixtures.ts";
import type { TidiedLibrary, Wanted } from "./tidying-fixtures.ts";

const WHOLE: Wanted = {
  topics: [
    ["Rust", "Programming languages"],
    ["编程语言", "Programming languages"],
  ],
  moves: [[[3, 4], "AI agents"]],
  tags: [
    ["rustlang", "Rust"],
    ["maps", null],
  ],
};

const filed = (topic: string, tags: ReadonlyArray<string>, title?: string) => [
  ...(title === undefined ? [] : [{ kind: "digest-title", body: title }]),
  { kind: "tags", body: tags.join("\n") },
  { kind: "topic", body: topic },
];

let library: TidiedLibrary;

const renamed = (from: string, to: string) => library.tidy({ topics: [[from, to]] });

const topic = async () => (await library.item(5)).topic;

beforeEach(async () => {
  library = await tidiedLibrary();
});

afterEach(() => library[Symbol.asyncDispose]());

describe("a Tidying", () => {
  it("is asked for again when a planned stop cut the first answer off", async () => {
    const { core, database } = library.instance;
    const id = await library.tidy(
      WHOLE,
      new Map([
        [
          "during",
          async () => {
            await giveBackRunning(core);
            await runJob(core, database.count("select max(id) as n from jobs"));
          },
        ],
      ]),
    );

    assert.equal(id, 1);
    assert.equal(library.asked.length, 2);
    assert.equal(await topic(), "Weather");
    assert.deepEqual(await library.offered(), ["Programming languages", "AI agents", "Weather"]);
  });

  it("gives every Item its new Topic and Tags and leaves it at least one Tag, and its Undo gives back all it changed", async () => {
    const before = await library.items();
    const id = await library.tidy({ ...WHOLE, tags: [...(WHOLE.tags ?? []), ["clouds", null]] });

    const [asked] = library.asked;

    assert.deepEqual(
      asked?.topics.map(({ name, items }) => [name, items]),
      [
        ["Rust", 2],
        ["Weather", 1],
        ["AI tools", 2],
        ["编程语言", 1],
      ],
    );
    assert.deepEqual(
      asked?.items.map((item) => item.title),
      ["Weather map", "Prompt notes", "Agents in the shell", "所有权", "Borrow checker"],
    );

    const after = await library.items();

    assert.deepEqual(
      after.map(({ parts }) => parts),
      [
        filed("Programming languages", ["Rust", "memory"], "Borrow checker"),
        filed("Programming languages", ["memory", "compilers"], "所有权"),
        filed("AI agents", ["agents"], "Agents in the shell"),
        filed("AI agents", ["prompting", "agents"], "Prompt notes"),
        filed("Weather", ["clouds"], "Weather map"),
        filed("Programming languages", ["Rust"]),
      ],
    );
    assert.deepEqual(
      after.map((item) => [item.topic, item.tags]),
      after.map(({ parts }) => [
        parts.at(-1)?.body,
        parts.find(({ kind }) => kind === "tags")?.body.split("\n"),
      ]),
    );
    assert.equal(
      library.instance.database.rowCount("ai_tasks", "kind = 'tidy' and result is null"),
      1,
    );
    assert.deepEqual(await library.offered(), ["Programming languages", "AI agents", "Weather"]);
    assert.deepEqual(await library.found("programming"), [1, 2, 6]);
    assert.deepEqual(await library.found("rustlang"), []);
    assert.deepEqual(await library.shown(), [
      {
        id,
        caller: null,
        items: 6,
        topics: [
          { from: ["Rust"], to: "Programming languages" },
          { from: ["编程语言"], to: "Programming languages" },
        ],
        moves: [{ items: 2, topic: "AI agents" }],
        tags: [
          { from: ["rustlang"], to: "Rust" },
          { from: ["maps"], to: null },
        ],
        corrected: [],
      },
    ]);
    assert.equal(await library.tidy({ tags: [["clouds", null]] }), id);

    assert.equal(await library.undone(id), 0);
    assert.deepEqual(await library.items(), before);
    assert.deepEqual(await library.found("programming"), []);
    assert.deepEqual(await library.found("rustlang"), [1, 6]);
    assert.deepEqual(await library.shown(), []);
    assert.equal(await library.undone(id), 0);
    assert.deepEqual(await library.items(), before);
  });

  it("is not made again once the owner took it back", async () => {
    const before = await library.items();

    await library.undone(await library.tidy(WHOLE));
    await library.tidy(WHOLE);
    assert.deepEqual(await library.items(), before);
    assert.deepEqual(
      library.asked[1]?.undone?.map(({ topics, moves, tags }) =>
        [topics, moves, tags].map(({ length }) => length),
      ),
      [[2, 1, 2]],
    );
    assert.equal(library.instance.database.rowCount("tidyings"), 1);
  });
});

const NEW_DIGEST = `
  create temp table older as select title, key_points, generation from digests where item_id = 5;
  delete from digests where item_id = 5;
  insert into digests (item_id, title, key_points, generation, created_at) select 5, title, key_points, generation, 1 from older;
  drop table older;`;

const CLIMATE: Wanted = { topics: [["Weather", "Climate"]], tags: [["agents", "AI agents"]] };

const UNDONE = `insert into tidyings (at, steps, undone_at) values (1, '{"topics":[{"from":["Weather"],"to":"Climate"}],"moves":[],"tags":[]}', 2)`;

const meeting = (moment: "during" | "before", script: string) =>
  new Map([
    [
      moment,
      () => {
        library.instance.database.script(script);
      },
    ],
  ]);

const RACES = [
  { moment: "during", change: "a new Digest with the same names", script: NEW_DIGEST },
  { moment: "before", change: "a new Digest with the same names", script: NEW_DIGEST },
  { moment: "before", change: "an Undo of the same change", script: UNDONE },
] as const;

const STOPS = [
  {
    change: "a lost claim",
    script: "update jobs set state = 'done', claim_expires = null where kind = 'tidy'",
  },
  { change: "a deleted subject", script: "delete from items where id = 1" },
  {
    change: "a break in the middle",
    script:
      "create trigger broken before insert on item_tags begin select raise(abort, 'broken'); end",
  },
];

describe("a Tidying meets", () => {
  it.each(RACES)(
    "$change ($moment the write): that Item stays, and the AI is not asked again",
    async ({ moment, script }) => {
      await library.tidy(CLIMATE, meeting(moment, script));
      assert.equal(await topic(), "Weather");
      assert.deepEqual((await library.item(4)).tags, ["prompting", "AI agents"]);
      assert.equal(library.asked.length, 1);
    },
  );

  it.each(STOPS)("$change: nothing is written", async ({ script }) => {
    const [, ...before] = await library.items();

    await library.tidy(CLIMATE, meeting("before", script));

    const kept = await Promise.all([2, 3, 4, 5, 6].map((id) => library.item(id)));

    assert.deepEqual(kept, before);
    assert.equal(library.instance.database.rowCount("tidyings"), 0);
    assert.equal(library.instance.database.rowCount("topics", "name = 'Climate'"), 0);
  });
});

const FRESH = `
  insert into topics (id, key, name) values (900, 'fresh', 'Fresh');
  insert into tags (id, key, name) values (900, 'fresh', 'fresh');
  update items set topic_id = 900 where id = 6;
  insert into item_tags (item_id, tag_id) values (6, 900);`;

const OTHER_LANGUAGE =
  "update ai_settings_revision set revision = revision + 1, language = case language when 'tr' then 'en' else 'tr' end";

const USELESS: Wanted = { moves: [[[0.5], "Climate"]] };

const openJobs = () =>
  library.instance.database.rowCount("jobs", "kind = 'tidy' and state <> 'done'");

const withdrawing = (itemId: number) => async () => {
  const { db } = library.instance.core;

  await commit(db, { withdrawn: digestWithdrawn(db, itemId) });
};

describe("one AI call of a Tidying", () => {
  it("changes no Topic and Tag that it was not told", async () => {
    await library.tidy(
      { topics: [[900, "Rust"], ...(CLIMATE.topics ?? [])], tags: [[900, null]] },
      meeting("during", FRESH),
    );

    const { topic: kept, tags } = await library.item(6);

    assert.deepEqual([kept, tags, await topic()], ["Fresh", ["rustlang", "fresh"], "Climate"]);
    assert.equal(library.asked.length, 1);
  });

  it("is not sent the title of a Digest that was withdrawn after it was read", async () => {
    await library.tidy(CLIMATE, new Map([["sending", withdrawing(3)]]));
    assert.deepEqual(
      library.asked.map(({ items }) => items.map(({ id }) => id)),
      [[5, 4, 2, 1]],
    );
    assert.equal(await topic(), "Climate");
  });

  it.each([
    { name: "the language changed under its answer", answer: CLIMATE },
    { name: "the settings changed under a useless answer", answer: USELESS },
  ])("is the last one when $name", async ({ answer }) => {
    const before = await library.items();
    const changed = () => {
      if (library.asked.length < 5) library.instance.database.exec(OTHER_LANGUAGE);

      return "again" as const;
    };

    await library.tidy(answer, new Map([["during", changed]]));
    assert.deepEqual([library.asked.length, openJobs()], [1, 0]);
    assert.deepEqual(await library.items(), before);
    assert.equal(library.instance.database.rowCount("tidyings"), 0);
  });

  it("is the third and last one when its subject is withdrawn under it", async () => {
    await library.tidy(USELESS);
    await library.retried(USELESS);
    await library.retried(CLIMATE, new Map([["during", withdrawing(1)]]));
    assert.deepEqual([library.asked.length, openJobs(), await topic()], [3, 0, "Weather"]);
  });

  it("is the last one when the library changes under each write", async () => {
    let writes = 0;
    const changed = () => {
      writes += 1;
      library.instance.database.exec("update items set title = title || 'x' where id = 5");

      return "again" as const;
    };

    await library.tidy(CLIMATE, new Map([["before", changed]]));
    assert.deepEqual([library.asked.length, openJobs(), await topic()], [1, 0, "Weather"]);
    assert.ok(writes > 1);
  });
});

const SPARE_TAGS = 7000;

const FIRST_SPARE = 1000;

const MANY_TAGS = `
  create temp table spare as with recursive n(id) as (select 0 union all select id + 1 from n where id < ${String(SPARE_TAGS - 1)}) select id from n;
  insert into tags (id, key, name) select ${String(FIRST_SPARE)} + id, 'a subject of its own ' || id, 'a subject of its own ' || id from spare;
  insert into items (id, source, kind, normalized_url, original_url, saved_at) select ${String(FIRST_SPARE)} + id, 'other', 'link', 'https://example.com/' || id, 'https://example.com/' || id, 1 from spare where id % 3 = 0;
  insert into item_tags (item_id, tag_id) select ${String(FIRST_SPARE)} + id - id % 3, ${String(FIRST_SPARE)} + id from spare;
  insert into digests (item_id, title, key_points, generation, created_at) select items.id, 'A', older.key_points, items.generation, 1 from items join digests as older on older.item_id = 5 where items.id >= ${String(FIRST_SPARE)};
  drop table spare;`;

const RUNS_MAX = 30;

describe("a Tidying of more Tags than one AI request holds", () => {
  it("joins Tags it was shown, names what it left out, and shows every Tag in later runs", async () => {
    library.instance.database.script(MANY_TAGS);

    const seen = new Set<number>();

    await library.tidy({ tags: [["rustlang", "memory"]] });
    assert.deepEqual((await library.item(1)).tags, ["memory"]);

    for (let run = 0; run < RUNS_MAX && seen.size < SPARE_TAGS; run += 1) {
      await library.tidy({});

      const { items = [], tags = [], tagsLeftOut = 0 } = library.asked.at(-1) ?? {};
      const spare = tags.flatMap(({ id }) =>
        id >= FIRST_SPARE && id < FIRST_SPARE + SPARE_TAGS ? [id] : [],
      );

      assert.deepEqual(
        [items.length, spare.length + tagsLeftOut],
        [5 + Math.ceil(SPARE_TAGS / 3), SPARE_TAGS],
      );

      for (const id of spare) seen.add(id);
    }

    assert.equal(seen.size, SPARE_TAGS);
  });
});

const dismissed = async (notice: "corrected" | "tidied", at: number) => {
  const { status } = await library.instance.send("POST", "/api/library-notices/dismiss", {
    notice,
    at,
  });

  assert.equal(status, 204);
};

const shownIds = async () => (await library.shown()).map(({ id }) => id);

const corrected = async (title: string) => {
  await library.correcting([{ id: 5, revision: await library.revision(5), title }]);
};

describe("the notice of a Tidying", () => {
  it("stays away once dismissed, with every older one, and the next one shows", async () => {
    const first = await renamed("Weather", "Beta");
    const second = await renamed("Beta", "Gamma");

    await corrected("Cloud map");
    assert.deepEqual(
      (await library.shown()).map(({ caller, corrected: items }) => [caller, items]),
      [
        ["Shell agent", [{ id: 5, title: "Cloud map" }]],
        [null, []],
      ],
    );

    const agent = second + 1;

    await dismissed("tidied", second);
    assert.deepEqual(await shownIds(), [agent]);
    await dismissed("tidied", first);
    assert.deepEqual(await shownIds(), [agent]);
    await dismissed("corrected", agent);
    assert.deepEqual(await shownIds(), []);
    assert.equal(await library.undone(second), 1);
    assert.deepEqual(await shownIds(), []);

    const next = await renamed("Gamma", "Delta");

    assert.deepEqual(await shownIds(), [next]);
    await corrected("Rain map");
    assert.deepEqual(await shownIds(), [next + 1, next]);
  });
});

const WEEK = `update tidyings set at = at - ${String(7 * DAY_MS)}`;

describe("the Undo of a Tidying", () => {
  it("goes back step by step, the newest first, also where an old name came back", async () => {
    const first = await renamed("Weather", "Beta");
    const second = await renamed("Beta", "Gamma");
    const third = await renamed("Gamma", "Beta");

    assert.equal(await library.undone(first), 1);
    assert.equal(await topic(), "Beta");
    assert.equal((await library.shown())[0]?.id, third);
    assert.equal(await library.undone(third), 0);
    assert.equal(await topic(), "Gamma");
    assert.equal((await library.shown())[0]?.id, second);
    assert.equal(await library.undone(second), 0);
    assert.equal(await topic(), "Beta");
  });

  it("keeps a middle change of another field that was undone while a newer one stood", async () => {
    const first = await renamed("Weather", "First");
    const second = await library.tidy({ tags: [["maps", "middle"]] });
    const afterMiddle = await library.item(5);
    const third = await library.tidy({ topics: [["First", "Last"]], tags: [["clouds", "last"]] });

    assert.deepEqual([await library.undone(second), await library.undone(third)], [1, 0]);
    assert.deepEqual(await library.item(5), afterMiddle);
    assert.equal(await library.undone(first), 1);
    assert.deepEqual(await library.item(5), afterMiddle);
  });

  it("keeps a middle change that it skipped, also when the newest is undone between its read and its write", async () => {
    const first = await renamed("Weather", "Beta");
    const second = await renamed("Beta", "Gamma");
    const third = await renamed("Gamma", "Delta");
    const middle = await library.undoing(second, async () => {
      await library.undone(third);
    });

    assert.deepEqual([middle.status, middle.body, await topic()], [200, '{"kept":1}', "Gamma"]);
    assert.deepEqual([await library.undone(first), await topic()], [1, "Gamma"]);
  });

  it("leaves an Item with a new Digest, also one with the same names, and one that was deleted", async () => {
    const id = await library.tidy(WHOLE);
    const stays = await library.item(5);

    library.instance.database.script(NEW_DIGEST);
    await deleteItem(library.instance, 4);
    assert.equal(await library.undone(id), 1);
    assert.deepEqual(await library.item(5), stays);
    assert.equal((await library.item(1)).topic, "Rust");
  });

  it("reads again when an Item gets a new Digest before the write", async () => {
    const id = await library.tidy(WHOLE);
    const stays = await library.item(5);
    const answer = await library.undoing(id, () => {
      library.instance.database.script(NEW_DIGEST);
    });

    assert.deepEqual([answer.status, answer.body], [200, '{"kept":1}']);
    assert.deepEqual(await library.item(5), stays);
    assert.equal((await library.item(1)).topic, "Rust");
  });

  it("is refused after 7 days, also when they end between its read and its write", async () => {
    const id = await renamed("Weather", "Climate");
    const { database } = library.instance;

    const late = await library.undoing(id, () => {
      database.exec(WEEK);
    });

    assert.deepEqual([late.status, await topic()], [404, "Climate"]);
    assert.equal((await library.undoing(id)).status, 404);
    assert.deepEqual(await library.shown(), []);

    await renamed("Climate", "Sky");
    assert.equal(database.rowCount("tidied_items", "tidying_id = ?", id), 0);
  });

  it("forgets after 7 days what a skipped Item had, and keeps the steps", async () => {
    const { database } = library.instance;
    const first = await renamed("Weather", "Climate");
    const rowsLeft = () => database.rowCount("tidied_items", "tidying_id = ?", first);

    await renamed("Climate", "Sky");
    assert.deepEqual([await library.undone(first), rowsLeft()], [1, 1]);
    database.exec(WEEK);
    await renamed("Sky", "Air");
    assert.deepEqual([rowsLeft(), database.rowCount("tidyings", "id = ?", first)], [0, 1]);
  });

  it("changes nothing while a Restore holds the library, and in another library", async () => {
    const id = await library.tidy(WHOLE);
    const after = await library.items();
    const { instance } = library;
    const elsewhere = await instance.send("POST", `/api/tidyings/${String(id)}/undo`, null, {
      [DATABASE_HEADER]: "another",
    });

    assert.equal(elsewhere.status, 412);
    holdLibrary(instance, "running", null);
    assert.equal((await library.undoing(id)).status, 503);
    instance.database.exec("delete from restores");
    assert.deepEqual(await library.items(), after);
  });
});
