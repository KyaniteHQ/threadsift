import { and } from "drizzle-orm";

import { ITEM_CHANGED_CODE } from "../../../core/contract/access-contract.ts";
import { catalogKey, differsInCapitals, spellingsOf } from "../../../core/contract/catalog-key.ts";
import type { Correction, Revisions } from "../../../core/contract/correction-contract.ts";
import type { TidySteps } from "../../../core/contract/tidying-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { commit, readAlone, written } from "../../../core/library-hold/change.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged } from "../../../core/library-hold/library-identity.ts";
import { itemRevisions, items } from "../../../core/schema/schema.ts";
import { itemsUnchanged } from "../../item/core/item-rows.ts";
import type { FiledWords } from "../../item/core/search-rebuilt.ts";
import type { Respelled } from "./catalog-names.ts";
import { carriersRead, filingReads, namedWords, namesById, tidyingStored } from "./filing.ts";
import type { Names, ReadItem } from "./filing.ts";

const TRIES_MAX = 3;

const NO_STEPS: TidySteps = { topics: [], moves: [], tags: [] };

interface Corrections {
  readonly caller: string;
  readonly library: string;
  readonly changes: ReadonlyArray<Correction>;
}

type Corrected =
  | { readonly kind: "corrected"; readonly items: Revisions }
  | { readonly kind: typeof ITEM_CHANGED_CODE; readonly items: Revisions }
  | { readonly kind: "missing" }
  | { readonly kind: "untitled"; readonly id: number };

function revisionsRead(db: Database, ids: ReadonlyArray<number>) {
  return db
    .select({ id: itemRevisions.itemId, revision: itemRevisions.revision })
    .from(itemRevisions)
    .where(among(itemRevisions.itemId, ids))
    .orderBy(itemRevisions.itemId);
}

function newSpellings(
  carried: ReadonlyArray<number>,
  sent: ReadonlyArray<string>,
  names: ReadonlyMap<number, string>,
) {
  return carried.flatMap((id) => {
    const from = names.get(id);
    const to = sent.find((name) => from !== undefined && differsInCapitals(from, name));

    return from === undefined || to === undefined ? [] : [[id, { from, to }] as const];
  });
}

function respelledIn(
  changes: ReadonlyArray<Correction>,
  readable: ReadonlyMap<number, ReadItem>,
  names: Names,
): Respelled {
  const read = changes.flatMap((change) => {
    const item = readable.get(change.id);

    return item === undefined ? [] : { item, change };
  });

  return {
    topics: new Map(
      read.flatMap(({ item: { topicId }, change: { topic } }) =>
        newSpellings(
          topicId === null ? [] : [topicId],
          topic === undefined ? [] : [topic],
          names.topics,
        ),
      ),
    ),
    tags: new Map(
      read.flatMap(({ item: { tagIds }, change: { tags = [] } }) =>
        newSpellings(tagIds, tags, names.tags),
      ),
    ),
  };
}

function namesAfter(names: ReadonlyMap<number, string>, respelled: Respelled["topics"]) {
  return new Map([...names, ...Array.from(respelled, ([id, { to }]) => [id, to] as const)]);
}

function wordsOf(
  item: ReadItem,
  { title, topic, tags }: Correction,
  names: Readonly<{ now: Names; after: Names }>,
  spelled: Readonly<Record<"topics" | "tags", ReadonlyMap<string, string>>>,
): FiledWords | null {
  const now = namedWords(item, names.now);
  const kept = namedWords(item, names.after);
  const words = {
    id: item.id,
    title: title === undefined || title === item.title ? null : title,
    topic: topic === undefined ? kept.topic : (spelled.topics.get(catalogKey(topic)) ?? topic),
    tags:
      tags === undefined
        ? kept.tags
        : tags.map((name) => spelled.tags.get(catalogKey(name)) ?? name),
  };
  const same =
    words.title === null &&
    (topic === undefined || words.topic === now.topic) &&
    (tags === undefined || words.tags.join("\n") === now.tags.join("\n"));

  return same ? null : words;
}

export async function correctItems(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  asked: Corrections,
  tries = TRIES_MAX,
): Promise<Corrected | LibraryChanged> {
  const { db, jobs } = ports;
  const { caller, library, changes } = asked;
  const ids = changes.map(({ id }) => id);
  const [identity, revisions, read, topics, tags] = await db.batch([
    libraryRead(db),
    revisionsRead(db, ids),
    ...filingReads(db, among(items.id, ids)),
  ]);

  if (!readShows(library, identity)) return LIBRARY_CHANGED;

  if (revisions.length < ids.length) return { kind: "missing" };

  const readable = new Map(read.map((item) => [item.id, item]));
  const now = { topics: namesById(topics), tags: namesById(tags) };
  const respelled = respelledIn(changes, readable, now);
  const after = {
    topics: namesAfter(now.topics, respelled.topics),
    tags: namesAfter(now.tags, respelled.tags),
  };
  const spelled = {
    topics: spellingsOf([...after.topics.values(), ...changes.flatMap(({ topic }) => topic ?? [])]),
    tags: spellingsOf([...after.tags.values(), ...changes.flatMap((change) => change.tags ?? [])]),
  };
  const untitled = changes.find(
    ({ id, title }) => title !== undefined && readable.get(id)?.digest === null,
  );

  if (untitled !== undefined) return { kind: "untitled", id: untitled.id };

  const stale = new Set<number>();
  const rows = changes.flatMap((change) => {
    const item = readable.get(change.id);
    const words = item === undefined ? null : wordsOf(item, change, { now, after }, spelled);

    if (item === undefined || (words !== null && item.revision !== change.revision)) {
      stale.add(change.id);
    }

    return words ?? [];
  });

  if (stale.size > 0) {
    return { kind: ITEM_CHANGED_CODE, items: revisions.filter(({ id }) => stale.has(id)) };
  }

  if (rows.length === 0) return { kind: "corrected", items: revisions };

  const spelling =
    respelled.topics.size + respelled.tags.size === 0
      ? null
      : { respelled, carriers: await carriersRead(db, respelled), names: after };
  const { holds, writes } = tidyingStored(db, read, { caller, steps: NO_STEPS, rows }, spelling);
  const stored = await commit(
    db,
    {
      filed: written(writes),
      items: readAlone(revisionsRead(db, ids)),
    },
    and(holds, itemsUnchanged(read), showsLibrary(library)),
  );

  if (stored !== null) {
    jobs.wake();

    return { kind: "corrected", items: stored.items };
  }

  if (tries === 1) throw new Error("The library changed under each try to correct Items");

  return correctItems(ports, asked, tries - 1);
}
