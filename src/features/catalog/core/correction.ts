import { and } from "drizzle-orm";

import { ITEM_CHANGED_CODE } from "../../../core/contract/access-contract.ts";
import { catalogKey, spellingsOf } from "../../../core/contract/catalog-key.ts";
import type { Correction, Revisions } from "../../../core/contract/correction-contract.ts";
import type { TidySteps } from "../../../core/contract/tidying-contract.ts";
import { newestTidying } from "../../../core/digest-state/tidying-rows.ts";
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
import type { FiledWords } from "../../item/core/search-rebuilt.ts";
import { filingReads, namedWords, namesById, tidyingStored } from "./filing.ts";
import type { ReadItem } from "./filing.ts";

const TRIES_MAX = 3;

const NO_STEPS: TidySteps = { topics: [], moves: [], tags: [] };

interface Corrections {
  readonly agent: string;
  readonly library: string;
  readonly changes: ReadonlyArray<Correction>;
}

type Corrected =
  | { readonly kind: "corrected"; readonly tidying: number | null; readonly items: Revisions }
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

function wordsOf(
  item: ReadItem,
  { title, topic, tags }: Correction,
  names: Parameters<typeof namedWords>[1],
  spelled: Readonly<Record<"topics" | "tags", ReadonlyMap<string, string>>>,
): FiledWords | null {
  const now = namedWords(item, names);
  const words = {
    id: item.id,
    title: title === undefined || title === item.title ? null : title,
    topic: topic === undefined ? now.topic : (spelled.topics.get(catalogKey(topic)) ?? topic),
    tags:
      tags === undefined
        ? now.tags
        : tags.map((name) => spelled.tags.get(catalogKey(name)) ?? name),
  };
  const same =
    words.title === null &&
    words.topic === now.topic &&
    words.tags.join("\n") === now.tags.join("\n");

  return same ? null : words;
}

export async function correctItems(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  asked: Corrections,
  tries = TRIES_MAX,
): Promise<Corrected | LibraryChanged> {
  const { db, jobs } = ports;
  const { agent, library, changes } = asked;
  const ids = changes.map(({ id }) => id);
  const [identity, revisions, read, topics, tags] = await db.batch([
    libraryRead(db),
    revisionsRead(db, ids),
    ...filingReads(db, among(items.id, ids)),
  ]);

  if (!readShows(library, identity)) return LIBRARY_CHANGED;

  if (revisions.length < ids.length) return { kind: "missing" };

  const names = { topics: namesById(topics), tags: namesById(tags) };
  const spelled = {
    topics: spellingsOf(names.topics.values()),
    tags: spellingsOf(names.tags.values()),
  };
  const readable = new Map(read.map((item) => [item.id, item]));
  const untitled = changes.find(
    ({ id, title }) => title !== undefined && readable.get(id)?.digest === null,
  );

  if (untitled !== undefined) return { kind: "untitled", id: untitled.id };

  const stale = new Set<number>();
  const rows = changes.flatMap((change) => {
    const item = readable.get(change.id);
    const words = item === undefined ? null : wordsOf(item, change, names, spelled);

    if (item === undefined || (words !== null && item.revision !== change.revision)) {
      stale.add(change.id);
    }

    return words ?? [];
  });

  if (stale.size > 0) {
    return { kind: ITEM_CHANGED_CODE, items: revisions.filter(({ id }) => stale.has(id)) };
  }

  if (rows.length === 0) return { kind: "corrected", tidying: null, items: revisions };

  const { holds, writes } = tidyingStored(db, read, { agent, steps: NO_STEPS, rows });
  const stored = await commit(
    db,
    {
      filed: written(writes),
      tidying: readAlone(newestTidying(db)),
      items: readAlone(revisionsRead(db, ids)),
    },
    and(holds, showsLibrary(library)),
  );

  if (stored !== null) {
    jobs.wake();

    return { kind: "corrected", tidying: stored.tidying[0]?.id ?? null, items: stored.items };
  }

  if (tries === 1) throw new Error("The library changed under each try to correct Items");

  return correctItems(ports, asked, tries - 1);
}
