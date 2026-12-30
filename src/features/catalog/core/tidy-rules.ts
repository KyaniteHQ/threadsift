import { z } from "zod";

import { catalogKey, spellingsOf } from "../../../core/contract/catalog-key.ts";
import { codePointCount } from "../../../core/contract/code-points.ts";
import { CatalogName } from "../../../core/contract/digest-text.ts";
import { tidySchema } from "../../../core/contract/tidying-contract.ts";
import type { TidySteps } from "../../../core/contract/tidying-contract.ts";

export const TIDY_LIMITS = { topics: 6, moves: 6, tags: 20, droppedTags: 10 } as const;

const NAME_CHARACTERS_MAX = 60;

const FEWEST_MOVED = 20;

const MOVED_SHARE = 0.25;

const LARGEST_SHARE = 0.5;

const SHARED_FROM_ITEMS = 10;

const NEW_TOPIC_ITEMS_MIN = 2;

type Names = ReadonlyMap<number, string>;

export const TidyAnswerSchema = tidySchema(z.number().int());

export type TidyAnswer = z.output<typeof TidyAnswerSchema>;

export interface TidyQuestion {
  readonly items: ReadonlyArray<
    Readonly<{ id: number; topicId: number | null; tagIds: ReadonlyArray<number> }>
  >;
  readonly topics: Names;
  readonly tags: Names;
  readonly undone: ReadonlyArray<TidySteps>;
  readonly sent: Readonly<Record<"items" | "topics" | "tags", ReadonlyArray<number>>>;
  readonly held: ReadonlySet<number>;
}

interface Keyed {
  readonly id: number;
  readonly topic: string | null;
  readonly tags: ReadonlyArray<string>;
}

export function movedItemsMax(items: number): number {
  return Math.max(FEWEST_MOVED, Math.floor(items * MOVED_SHARE));
}

function pair(from: string | number, to: string | null): string {
  return JSON.stringify([from, to]);
}

function namePairs(steps: TidySteps["tags"]): ReadonlyArray<string> {
  return steps.flatMap(({ from, to }) =>
    from.map((name) => pair(catalogKey(name), to === null ? null : catalogKey(to))),
  );
}

function vocabulary(names: Names, sent: ReadonlyArray<number>, undone: ReadonlyArray<string>) {
  const keys = new Map(Array.from(names, ([id, name]) => [id, catalogKey(name)]));
  const spelled = spellingsOf(names.values());
  const sources = new Set<string>();
  const targets = new Set<string>();
  const nameOf = (key: string) => spelled.get(key) ?? key;
  const wasUndone = (from: string | number, to: string | null) => undone.includes(pair(from, to));
  const keysOf = (ids: ReadonlyArray<number>) =>
    [...new Set(ids)].flatMap((id) => keys.get(id) ?? []);

  return {
    keysOf,
    wasUndone,
    keysFrom: (ids: ReadonlyArray<number>, to: string | null) =>
      keysOf(ids.filter((id) => sent.includes(id))).filter(
        (key) => key !== to && !wasUndone(key, to),
      ),
    nameOf,
    namesOf: (chosen: ReadonlyArray<string>) => chosen.map((key) => nameOf(key)),
    wanted: (written: string): string | null => {
      const { success, data = "" } = CatalogName.safeParse(written);
      const key = catalogKey(data);

      if (!success || key === "" || codePointCount(data) > NAME_CHARACTERS_MAX) return null;

      if (!spelled.has(key)) spelled.set(key, data);

      return key;
    },
    chains: (from: ReadonlyArray<string>, to: string | null) =>
      from.some((key) => targets.has(key)) || (to !== null && sources.has(to)),
    taken: (from: ReadonlyArray<string>, to: string | null) => {
      for (const key of from) sources.add(key);

      if (to !== null) targets.add(to);
    },
  };
}

function shelf(question: TidyQuestion) {
  const { items, held, sent, undone } = question;
  const undoneMoves = undone
    .flatMap(({ moves }) => moves)
    .flatMap(({ items: ids, topic }) => ids.map((id) => pair(id, catalogKey(topic))));
  const undoneTopics = [...undoneMoves, ...undone.flatMap((run) => namePairs(run.topics))];
  const undoneTags = undone.flatMap((run) => namePairs(run.tags));
  const topics = vocabulary(question.topics, sent.topics, undoneTopics);
  const tags = vocabulary(question.tags, sent.tags, undoneTags);
  const now = new Map<number, Keyed>(
    items.map(({ id, topicId, tagIds }) => [
      id,
      {
        id,
        topic: topicId === null ? null : (topics.keysOf([topicId])[0] ?? null),
        tags: tags.keysOf(tagIds),
      },
    ]),
  );

  return {
    topics,
    tags,
    now,
    before: new Map(now),
    free: (chosen: (item: Keyed) => boolean) =>
      [...now.values()].filter((item) => !held.has(item.id) && chosen(item)),
    count: (chosen: (item: Keyed) => boolean) =>
      [...now.values()].filter((item) => chosen(item)).length,
    tooMany: (count: number) =>
      items.length >= SHARED_FROM_ITEMS && count > items.length * LARGEST_SHARE,
  };
}

type Shelf = ReturnType<typeof shelf>;

function topicSteps(on: Shelf, sent: ReadonlyArray<number>, answer: TidyAnswer) {
  const { topics, now } = on;
  const moved = new Set<number>();

  const placed = (
    chosen: ReadonlyArray<Keyed>,
    to: string,
    fewestInNew = 1,
  ): ReadonlyArray<number> => {
    const there = on.count(({ topic }) => topic === to);
    const going = chosen.filter(
      ({ id, topic }) =>
        topic !== to && !topics.wasUndone(id, to) && !topics.wasUndone(topic ?? "", to),
    );
    const ids = going.map(({ id }) => id);
    const fits =
      ids.length >= (there === 0 ? fewestInNew : 1) &&
      !on.tooMany(there + ids.length) &&
      new Set([...moved, ...ids]).size <= movedItemsMax(now.size);

    if (!fits) return [];

    for (const item of going) {
      moved.add(item.id);
      now.set(item.id, { ...item, topic: to });
    }

    return ids;
  };

  const joined = answer.topics.slice(0, TIDY_LIMITS.topics).flatMap(({ from, to: written }) => {
    const to = topics.wanted(written);

    if (to === null) return [];

    const keys = topics.keysFrom(from, to);
    const chosen = on.free(({ topic }) => topic !== null && keys.includes(topic));

    if (topics.chains(keys, to)) return [];

    const gone = placed(chosen, to);
    const emptied = keys.filter((key) =>
      chosen.some((item) => item.topic === key && gone.includes(item.id)),
    );

    if (emptied.length === 0) return [];

    topics.taken(keys, to);

    return [{ from: topics.namesOf(emptied), to: topics.nameOf(to) }];
  });

  const left = new Set(sent);
  const moves = answer.moves.slice(0, TIDY_LIMITS.moves).flatMap(({ items, topic: written }) => {
    const to = topics.wanted(written);
    const chosen = on.free(({ id }) => items.includes(id) && left.has(id));

    if (to === null || topics.chains([], to)) return [];

    const gone = placed(chosen, to, NEW_TOPIC_ITEMS_MIN);

    for (const id of gone) left.delete(id);

    return gone.length === 0 ? [] : [{ items: gone, topic: topics.nameOf(to) }];
  });

  return { topics: joined, moves };
}

function tagSteps(on: Shelf, answer: TidyAnswer): TidySteps["tags"] {
  const { tags, now, before } = on;
  const standsOnOne = (key: string) =>
    [...before.values()].filter((item) => item.tags.includes(key)).length < 2;
  const asked = answer.tags
    .slice(0, TIDY_LIMITS.tags)
    .flatMap<TidyAnswer["tags"][number]>(({ from, to }) =>
      to === null ? Array.from(new Set(from), (id) => ({ from: [id], to })) : { from, to },
    );
  let dropped = 0;

  return asked.flatMap(({ from, to: written }) => {
    const to = written === null ? null : tags.wanted(written);

    if (to === null && (written !== null || dropped === TIDY_LIMITS.droppedTags)) return [];

    const keys = tags.keysFrom(from, to);
    const has = (item: Keyed) => item.tags.some((key) => keys.includes(key));
    const changing = on.free(has);
    const fits =
      to === null
        ? keys.every((key) => standsOnOne(key)) && changing.every((item) => item.tags.length > 1)
        : !on.tooMany(on.count((item) => has(item) || item.tags.includes(to)));

    if (changing.length === 0 || tags.chains(keys, to) || !fits) return [];

    for (const item of changing) {
      const renamed = item.tags.flatMap((key) => (keys.includes(key) ? (to ?? []) : key));

      now.set(item.id, { ...item, tags: [...new Set(renamed)] });
    }

    if (to === null) dropped += 1;

    tags.taken(keys, to);

    const gone = keys.filter((key) => changing.some((item) => item.tags.includes(key)));

    return [{ from: tags.namesOf(gone), to: to === null ? null : tags.nameOf(to) }];
  });
}

export function tidied(question: TidyQuestion, answer: TidyAnswer) {
  const on = shelf(question);
  const steps: TidySteps = {
    ...topicSteps(on, question.sent.items, answer),
    tags: tagSteps(on, answer),
  };

  return {
    steps,
    changes: [...on.now.values()].flatMap((item) =>
      item === on.before.get(item.id)
        ? []
        : [
            {
              id: item.id,
              topic: item.topic === null ? null : on.topics.nameOf(item.topic),
              tags: on.tags.namesOf(item.tags),
            },
          ],
    ),
  };
}
