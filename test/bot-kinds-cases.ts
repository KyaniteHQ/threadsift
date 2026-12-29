import { z } from "zod";

import type { IntakeJobKind } from "../src/core/contract/job-contract.ts";
import type { BotJobKind } from "./bot-task-fixtures.ts";
import type { Instance, Json } from "./instance.ts";
import { REDDIT_THREAD, paste } from "./library-fixtures.ts";
import { seedTopicItems } from "./topic-fixtures.ts";

export type BotKindName = Exclude<BotJobKind, IntakeJobKind | "related_pick">;

export interface KindCase {
  readonly kind: BotKindName;
  readonly library: (instance: Instance) => Promise<number>;
  readonly answer: Json;
  readonly wrote: (instance: Instance, owner: number) => boolean;
  readonly moves: ReadonlyArray<{
    readonly name: string;
    readonly move: (instance: Instance, context: string) => void;
  }>;
}

const DigestContext = z.object({ itemId: z.number() });

export const DIGEST_ANSWER = {
  title: "Quasar lattice",
  topic: "Quasars",
  tags: ["quasar"],
  summary: "A short summary.",
  keyPoints: ["One point"],
};

function seedTopicOfTwo(instance: Instance): number {
  instance.database.exec("insert into topics (id, key, name) values (1, 'alpha', 'Alpha')");
  seedTopicItems(instance, { topicId: 1, from: 101, items: 2 });

  return 101;
}

export const KIND_CASES: ReadonlyArray<KindCase> = [
  {
    kind: "digest",
    library: (instance) =>
      paste(instance, "thread", {
        title: "A thread",
        url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
        content: JSON.stringify(REDDIT_THREAD),
        noDigest: true,
      }),
    answer: { ...DIGEST_ANSWER, keptComments: ["t1_c1"] },
    wrote: (instance, owner) =>
      instance.database.count("select count(*) as n from digests where item_id = ?", owner) === 1,
    moves: [
      {
        name: "a new content generation",
        move: (instance, context) => {
          instance.database.exec(
            "update items set generation = generation + 1 where id = ?",
            DigestContext.parse(JSON.parse(context)).itemId,
          );
        },
      },
    ],
  },
  {
    kind: "topic_overview",
    library: (instance) => Promise.resolve(seedTopicOfTwo(instance)),
    answer: {
      lines: [{ text: "Alpha covers two lattices.", items: [101, 102] }],
      unchanged: false,
    },
    wrote: (instance) =>
      instance.database.count(
        "select count(*) as n from topic_pages where topic_id = 1 and revision = 1",
      ) === 1,
    moves: [
      {
        name: "a new Digest of a sent Item",
        move: (instance) => {
          instance.database.exec("update digests set id = 7000 where item_id = 102");
        },
      },
      {
        name: "a deleted sent Item",
        move: (instance) => {
          instance.database.exec("delete from items where id = 102");
        },
      },
    ],
  },
];

export function caseOf(kind: BotKindName): KindCase {
  const found = KIND_CASES.find((one) => one.kind === kind);

  if (found === undefined) throw new Error(`no case for ${kind}`);

  return found;
}
