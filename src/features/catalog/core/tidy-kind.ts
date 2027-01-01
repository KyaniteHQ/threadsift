import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import {
  AI_DEADLINE_MS,
  AI_INPUT_BYTES,
  requestBytes,
} from "../../../core/contract/ai-contract.ts";
import { catalogKey } from "../../../core/contract/catalog-key.ts";
import { DigestIdSchema } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { ReadingLanguageSchema } from "../../../core/contract/reading-language.ts";
import { TidyStepsSchema } from "../../../core/contract/tidying-contract.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import { lastUndoneAre, lastUndoneRuns } from "../../../core/digest-state/tidying-rows.ts";
import { settled } from "../../../core/jobs/job-outcome.ts";
import type { SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import { defineItemJob } from "../../../core/jobs/job-spec.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { among, listText } from "../../../core/kernel/sql-expressions.ts";
import { aiTasks, digests } from "../../../core/schema/schema.ts";
import { defineAiKind } from "../../ai/core/ai-kind.ts";
import { readRevision, revisionOf } from "../../ai/core/ai-settings-revision.ts";
import { TagIds, filingReads, namesById, tidyingStored } from "./filing.ts";
import type { ReadItem } from "./filing.ts";
import { tidied } from "./tidy-rules.ts";
import type { TidyAnswer } from "./tidy-rules.ts";
import { TIDY_TASK_KIND, tidyTask } from "./tidy-task.ts";

const REBUILDS_MAX = 3;

const TAGS_SHARE = 1 / 2;

const GOLDEN_RATIO = 0.618033988749895;

const SentSchema = z.object({
  id: z.number().int().positive(),
  digest: DigestIdSchema,
  title: z.string(),
  topicId: z.number().int().positive().nullable(),
  tagIds: TagIds,
});

const ContextSchema = z
  .object({
    language: ReadingLanguageSchema,
    items: WholeCount,
    sent: z.array(SentSchema.readonly()).readonly(),
    topics: TagIds,
    tags: TagIds,
  })
  .readonly();

type Context = z.output<typeof ContextSchema>;

async function readLibrary(db: Database) {
  const [undone, revision, items, topics, tags] = await db.batch([
    lastUndoneRuns(db),
    readRevision(db),
    ...filingReads(db),
  ]);

  return {
    undone: undone.map(({ steps }) => TidyStepsSchema.parse(JSON.parse(steps))),
    undoneIds: undone.map(({ id }) => id),
    language: revisionOf(revision).language,
    items,
    topics: namesById(topics),
    tags: namesById(tags),
  };
}

type Library = Awaited<ReturnType<typeof readLibrary>>;

function listedNames(names: ReadonlyMap<number, string>, used: ReadonlyArray<number>) {
  const uses = new Map<number, number>();

  for (const id of used) uses.set(id, (uses.get(id) ?? 0) + 1);

  return Array.from(uses, ([id, items]) => ({ id, name: names.get(id) ?? "", items }));
}

type ListedName = ReturnType<typeof listedNames>[number];

function listedBytes(entry: object): number {
  return utf8Length(JSON.stringify(entry)) + 1;
}

function tagsThatFit(tags: ReadonlyArray<ListedName>, room: number, turn: number) {
  if (tags.reduce((bytes, tag) => bytes + listedBytes(tag), 0) <= room) return tags;

  const keys = new Map(tags.map(({ id, name }) => [id, catalogKey(name)]));
  const keyOf = ({ id }: ListedName) => keys.get(id) ?? "";
  const alike = tags.toSorted((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
  const start = Math.floor(((turn * GOLDEN_RATIO) % 1) * tags.length);
  const chosen = new Set<ListedName>();
  let left = room;

  const choose = (from: ReadonlyArray<ListedName>, share: number) => {
    const reserved = left - share;

    for (const tag of from) {
      if (chosen.has(tag)) continue;

      const bytes = listedBytes(tag);

      if (left - bytes < reserved) break;

      left -= bytes;
      chosen.add(tag);
    }
  };

  choose(
    tags.filter(({ items }) => items > 1).toSorted((a, b) => b.items - a.items),
    room / 3,
  );
  choose(tags, room / 3);
  choose([...alike.slice(start), ...alike.slice(0, start)], left);

  return tags.filter((tag) => chosen.has(tag));
}

function tidyInput({ items, topics, tags, undone }: Library, room: number, turn: number) {
  const listed = {
    topics: listedNames(
      topics,
      items.flatMap(({ topicId }) => topicId ?? []),
    ),
    ...(undone.length === 0 ? null : { undone }),
  };
  const inUse = listedNames(
    tags,
    items.flatMap(({ tagIds }) => tagIds),
  );
  const described = items.flatMap(({ id, digest, title, topicId, tagIds }) => {
    if (digest === null || title === null) return [];

    const shown = { id, title, topic: topicId, tags: tagIds };

    return [{ shown, bytes: listedBytes(shown), sent: { id, digest, title, topicId, tagIds } }];
  });
  const allItems = described.reduce((sum, { bytes }) => sum + bytes, 0);
  const forNames =
    room - listedBytes({ ...listed, tags: [], tagsLeftOut: inUse.length, items: [] });
  const shownTags = tagsThatFit(inUse, Math.max(forNames * TAGS_SHARE, forNames - allItems), turn);
  const tagsLeftOut = inUse.length - shownTags.length;
  const names = {
    ...listed,
    tags: shownTags,
    ...(tagsLeftOut === 0 ? null : { tagsLeftOut }),
  };
  const sent: Array<Context["sent"][number]> = [];
  const shown: Array<object> = [];
  let left = room - utf8Length(JSON.stringify({ ...names, items: shown }));

  for (const item of described) {
    left -= item.bytes;

    if (left < 0) break;

    shown.push(item.shown);
    sent.push(item.sent);
  }

  return {
    sent,
    topics: names.topics.map(({ id }) => id),
    tags: names.tags.map(({ id }) => id),
    input: JSON.stringify({ ...names, items: shown }),
  };
}

function filedAs({ digest, title, topicId, tagIds }: Omit<ReadItem, "id" | "revision">) {
  return listText([digest ?? 0, title ?? "", topicId ?? 0, ...tagIds]);
}

async function tidyWrites(db: Database, { sent, topics, tags }: Context, answer: TidyAnswer) {
  const library = await readLibrary(db);
  const told = new Map(sent.map((item) => [item.id, filedAs(item)]));
  const { steps, changes } = tidied(
    {
      ...library,
      sent: { items: [...told.keys()], topics, tags },
      held: new Set(
        library.items.flatMap((item) =>
          (told.get(item.id) ?? filedAs(item)) === filedAs(item) ? [] : item.id,
        ),
      ),
    },
    answer,
  );

  if (changes.length === 0) return null;

  const { holds, writes } = tidyingStored(db, library.items, {
    caller: null,
    steps,
    rows: changes.map(({ id, topic, tags: named }) => ({ id, title: null, topic, tags: named })),
  });

  return { holds: sql`${holds} and ${lastUndoneAre(db, library.undoneIds)}`, writes };
}

async function tidiedOutcome(
  outcome: SettledOutcome,
  read: () => ReturnType<typeof tidyWrites>,
  rebuildsLeft = REBUILDS_MAX,
): Promise<SettledOutcome> {
  const tidying = await read();

  if (tidying === null) return outcome;

  const { holds, writes } = tidying;

  return {
    ...outcome,
    writes: [...outcome.writes, ...writes],
    precondition: {
      holds,
      rebuild: () => {
        if (rebuildsLeft > 0) return tidiedOutcome(outcome, read, rebuildsLeft - 1);

        report("tidying-overtaken", { rebuilds: REBUILDS_MAX });

        return Promise.resolve(outcome);
      },
    },
  };
}

function tasksNotCutOff(jobId: number) {
  return and(eq(aiTasks.jobId, jobId), sql`${aiTasks.refusal} is not 'lease-lost'`);
}

export const tidyKind = defineAiKind({
  kind: TIDY_TASK_KIND,
  context: ContextSchema,
  label: "Tidying",
  task: ({ language, items }) => tidyTask(language, items),
  prepare: async ({ db }, job) => {
    if ((await db.$count(aiTasks, tasksNotCutOff(job.id))) > job.attempts) {
      report("tidying-stale", { jobId: job.id });

      return settled({ writes: [] });
    }

    const library = await readLibrary(db);
    const { language } = library;
    const items = library.items.length;
    const room = AI_INPUT_BYTES - requestBytes(tidyTask(language, items));
    const { input, ...asked } = tidyInput(library, room, job.id);
    const digestIds = asked.sent.map(({ digest }) => digest);

    if (digestIds.length === 0) {
      report("tidy-input-refused", { jobId: job.id, items });

      return settled({ writes: [] });
    }

    return {
      kind: "ask",
      context: { language, items, ...asked },
      input,
      startsWhile: sql`${db.$count(digests, among(digests.id, digestIds))} = ${digestIds.length}`,
      basis: undefined,
      inputRevision: Math.max(...digestIds),
    };
  },
  publish: (db, { context, result }) => ({
    writes: [],
    settle: (outcome) => tidiedOutcome(outcome, () => tidyWrites(db, context, result)),
  }),
});

export const tidyHandler = defineItemJob("tidy", {
  deadlineMs: AI_DEADLINE_MS,
  attempt: tidyKind.attempt,
});
