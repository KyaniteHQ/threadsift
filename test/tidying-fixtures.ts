import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteInsertBase, SQLiteSelectBase, SQLiteUpdateBase } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import {
  CorrectedSchema,
  CorrectionConflictSchema,
} from "../src/core/contract/correction-contract.ts";
import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import {
  TidyStepsSchema,
  TidyingsSchema,
  UndoneSchema,
} from "../src/core/contract/tidying-contract.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { fakeAnswer, lastLineOf } from "../tools/sample-instance/fake-claude.ts";
import { createAgentToken } from "./agent-token.ts";
import { queuedJob } from "./bot-task-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { NO_AI_ADDRESS, jobLoopIdle, pasteInOrder, saveProvider } from "./library-fixtures.ts";

const NamedSchema = z.array(z.object({ id: z.number(), name: z.string(), items: z.number() }));

const InputSchema = z.object({
  topics: NamedSchema,
  tags: NamedSchema,
  tagsLeftOut: z.number().optional(),
  undone: z.array(TidyStepsSchema).optional(),
  items: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      topic: z.number().nullable(),
      tags: z.array(z.number()),
    }),
  ),
});

type Input = z.infer<typeof InputSchema>;

type Name = string | number;

export interface Wanted {
  readonly topics?: ReadonlyArray<readonly [Name, string]>;
  readonly moves?: ReadonlyArray<readonly [ReadonlyArray<number>, string]>;
  readonly tags?: ReadonlyArray<readonly [Name, string | null]>;
}

function tidyAnswer({ topics, tags }: Input, wanted: Wanted) {
  const idsIn = (names: Input["topics"], named: Name) =>
    typeof named === "number"
      ? [named]
      : names.flatMap(({ id, name }) => (name === named ? id : []));

  return {
    topics: (wanted.topics ?? []).map(([from, to]) => ({ from: idsIn(topics, from), to })),
    moves: (wanted.moves ?? []).map(([items, topic]) => ({ items, topic })),
    tags: (wanted.tags ?? []).map(([from, to]) => ({ from: idsIn(tags, from), to })),
  };
}

const CorrectingSchema = z.union([
  CorrectionConflictSchema,
  CorrectedSchema,
  z.object({ error: z.string() }),
]);

type Queries = Parameters<Database["batch"]>[0];

const MOMENTS = [
  ["sending", /^insert into "ai_tasks"/u],
  ["before", /^(?:insert into|update) "tidyings"/u],
] as const;

type Race = () => "again" | void | Promise<void>;

type Races = ReadonlyMap<(typeof MOMENTS)[number][0] | "during" | "read", Race>;

const momentOf = (queries: Queries) =>
  MOMENTS.find(([, writes]) =>
    queries.some(
      (query) =>
        (is(query, SQLiteInsertBase) || is(query, SQLiteUpdateBase)) &&
        writes.test(query.toSQL().sql),
    ),
  )?.[0];

const readsRevisions = (queries: Queries) =>
  queries.some(
    (query) =>
      is(query, SQLiteSelectBase) && /^select [^(]* from "item_revisions"/u.test(query.toSQL().sql),
  );

const PartSchema = z.object({ kind: z.string(), body: z.string() });

const LIBRARY = [
  { title: "Borrow checker", topic: "Rust", tags: ["rustlang", "memory"] },
  { title: "所有权", topic: "编程语言", tags: ["memory", "compilers"] },
  { title: "Agents in the shell", topic: "AI tools", tags: ["agents"] },
  { title: "Prompt notes", topic: "AI tools", tags: ["prompting", "agents"] },
  { title: "Weather map", topic: "Weather", tags: ["maps", "clouds"] },
  { title: "No Digest any more", topic: "Rust", tags: ["rustlang"] },
];

const IDS = LIBRARY.map((_, at) => at + 1);

const WITHOUT_DIGEST = `
  delete from digests where item_id = 6;
  delete from search_parts where item_id = 6 and kind in ('digest-title', 'key-points');`;

let seeded: Promise<Uint8Array> | undefined;

async function seededLibrary(): Promise<Uint8Array> {
  const instance = await Instance.start({ fakeAiAddress: NO_AI_ADDRESS, secretKey: SECRET_KEY });

  try {
    await instance.setUp();

    const ids = await pasteInOrder(
      instance,
      LIBRARY.map((fixture, at) => [`tidied-${String(at)}`, fixture] as const),
    );

    assert.deepEqual(ids, IDS);
    await saveProvider(instance);
    instance.database.script(WITHOUT_DIGEST);

    return await snapshotDatabase(instance.databaseFile);
  } finally {
    await instance.close();
  }
}

export type TidiedLibrary = Awaited<ReturnType<typeof tidiedLibrary>>;

export async function tidiedLibrary() {
  seeded ??= seededLibrary();
  const snapshot = await seeded;

  await using cleanup = new AsyncDisposableStack();
  const asked: Array<Input> = [];
  let wanted: Wanted = {};
  let races: Races = new Map();
  const meet = async (moment: Parameters<Races["get"]>[0]) => {
    const race = races.get(moment);

    races = new Map([...races].filter(([at]) => at !== moment));

    if (race !== undefined && (await race()) === "again") {
      races = new Map([...races, [moment, race]]);
    }
  };

  const model = await fakeModel(async (prompt) => {
    const input = InputSchema.parse(JSON.parse(lastLineOf(prompt)));

    asked.push(input);
    await meet("during");

    return fakeAnswer(tidyAnswer(input, wanted));
  });

  cleanup.defer(() => model.stop());

  const instance = await Instance.start({
    snapshot,
    secretKey: SECRET_KEY,
    fakeAiAddress: model.url,
    wrapDatabase: (db) => {
      const batch = db.batch.bind(db);

      db.batch = async (queries) => {
        const moment = momentOf(queries);

        if (moment !== undefined) await meet(moment);

        const answers = await batch(queries);

        if (readsRevisions(queries)) await meet("read");

        return answers;
      };

      return db;
    },
  });

  cleanup.defer(() => instance.close());
  await instance.setUp();

  const { database } = instance;
  const { value: token } = await createAgentToken(instance, "Shell agent", { scopes: ["change"] });

  const item = async (id: number) => {
    const { digestTitle: title, digestTopic: topic, tags } = await instance.detail(id);

    return {
      title,
      topic,
      tags,
      parts: database.rows(
        PartSchema,
        "select kind, body from search_parts where item_id = ? and kind in ('digest-title', 'topic', 'tags') order by kind",
        id,
      ),
    };
  };

  const newest = () => database.count("select coalesce(max(id), 0) as n from tidyings");

  const run = async (answer: Wanted, meeting: Races) => {
    wanted = answer;
    races = meeting;
    instance.core.jobs.wake();
    await jobLoopIdle(instance);

    for (const [moment, race] of races) assert.equal(race(), "again", `no ${moment}`);
  };

  const resources = cleanup.move();

  return {
    instance,
    asked,
    item,
    items: () => Promise.all(IDS.map((id) => item(id))),
    tidy: async (answer: Wanted, meeting: Races = new Map()) => {
      queuedJob(instance, { kind: "tidy", itemId: 1 });
      await run(answer, meeting);

      return newest();
    },
    retried: async (answer: Wanted, meeting: Races = new Map()) => {
      database.exec("update jobs set next_attempt_at = 0 where state = 'queued'");
      await run(answer, meeting);
    },
    undoing: (id: number, before?: Race) => {
      races = new Map(before && [["before", before]]);

      return instance.send("POST", `/api/tidyings/${String(id)}/undo`);
    },
    correcting: async (
      changes: Json,
      race?: Race,
      held = database.libraryName(),
      moment: "before" | "read" = "before",
    ) => {
      races = new Map(race && [[moment, race]]);

      const answer = await instance.sendWithToken(token, "PATCH", "/api/v1/items", {
        library: held,
        changes,
      });

      return { status: answer.status, body: CorrectingSchema.parse(JSON.parse(answer.body)) };
    },
    revision: async (id: number) => (await instance.detail(id)).revision,
    undone: async (id: number) =>
      (await instance.read("POST", `/api/tidyings/${String(id)}/undo`, UndoneSchema)).kept,
    shown: async () => (await instance.read("GET", "/api/tidyings", TidyingsSchema)).tidyings,
    offered: async () => {
      const { counts } = await instance.read("GET", "/api/v1/items", ItemListResponseSchema);

      return counts.topics.map(({ name }) => name);
    },
    found: async (words: string) => {
      const path = `/api/v1/items?q=${encodeURIComponent(words)}`;
      const { items } = await instance.read("GET", path, ItemListResponseSchema);

      return items.map(({ id }) => id).toSorted((a, b) => a - b);
    },
    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  };
}
