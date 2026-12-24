import { z } from "zod";

import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import { accept } from "./accept-fixtures.ts";
import { Instance } from "./instance.ts";
import { pasteTopics } from "./overview-gap-fixtures.ts";
import { seedTopicItems } from "./pin-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";
import type { SeedState } from "./proposal-seed.ts";

export { headsOf } from "./proposal-seed.ts";

const IdSchema = z.object({ id: z.number() });

export function topicId(instance: Instance, name: string): number {
  const [row] = instance.database.rows(IdSchema, "select id from topics where name = ?", name);

  if (row === undefined) throw new Error(`no Topic named ${name}`);

  return row.id;
}

export function proposeTopics(
  instance: Instance,
  [from, into]: readonly [string, string],
  state: SeedState = "open",
  reason = "Same subject.",
): number {
  return seedProposal(
    instance,
    "topic-merge",
    { fromTopicId: topicId(instance, from), intoTopicId: topicId(instance, into) },
    { reason, state },
  );
}

export const topicMergeLines = async (instance: Instance): Promise<ReadonlyArray<string>> =>
  (await instance.read("GET", "/api/log", LogPageSchema)).entries.flatMap((entry) =>
    entry.action === "merge-topic"
      ? [`${entry.from} into ${entry.into} | ${String(entry.items)} Items`]
      : [],
  );

export const itemsOf = (instance: Instance, topic: number): number =>
  instance.database.count("select count(*) as n from items where topic_id = ?", topic);

export const answerOf = async (
  instance: Instance,
  id: number,
): Promise<readonly [number, unknown]> => {
  const { status, body } = await accept(instance, id);

  return [status, JSON.parse(body)];
};

export interface Library {
  readonly instance: Instance;
  readonly loser: number;
  readonly survivor: number;
  readonly proposal: number;
}

const withInstance = async (run: (instance: Instance) => Promise<void>): Promise<void> => {
  const instance = await Instance.start();

  try {
    await instance.setUp();
    await run(instance);
  } finally {
    await instance.close();
  }
};

export const withLibrary = (run: (library: Library) => Promise<void>): Promise<void> =>
  withInstance(async (instance) => {
    await pasteTopics(instance, { Loser: ["loser"], Survivor: ["survivor"] });

    const loser = topicId(instance, "Loser");

    seedTopicItems(instance, { topicId: loser, from: 1000, items: 2 });
    await run({
      instance,
      loser,
      survivor: topicId(instance, "Survivor"),
      proposal: proposeTopics(instance, ["Loser", "Survivor"]),
    });
  });
