import { and } from "drizzle-orm";

import { RecordedStepsSchema } from "../../../core/contract/tidying-contract.ts";
import type { Tidying } from "../../../core/contract/tidying-contract.ts";
import {
  canBeUndone,
  standingTidyings,
  tidyingUndone,
  undoReads,
} from "../../../core/digest-state/tidying-rows.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { commit, readAlone, written } from "../../../core/library-hold/change.ts";
import {
  LIBRARY_CHANGED,
  libraryChanged,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { items } from "../../../core/schema/schema.ts";
import { TagIds, filed, filingReads, namedWords, namesById } from "./filing.ts";

const TRIES_MAX = 3;

export async function readTidyings(db: Database): Promise<ReadonlyArray<Tidying>> {
  const standing = await standingTidyings(db);

  return standing.map(({ id, caller, left, steps }) => {
    const {
      topics,
      moves,
      tags,
      items: changed = left,
    } = RecordedStepsSchema.parse(JSON.parse(steps));

    return {
      id,
      caller,
      items: changed,
      topicsJoined: topics.flatMap(({ from }) => from).length,
      groupsMoved: moves.length,
      tagsJoined: tags.flatMap(({ from, to }) => (to === null ? [] : from)).length,
      tagsDropped: tags.flatMap(({ from, to }) => (to === null ? from : [])).length,
    };
  });
}

type Undone = { readonly kind: "undone"; readonly kept: number } | { readonly kind: "missing" };

export async function undoTidying(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  id: number,
  shown: ShownLibrary,
  tries = TRIES_MAX,
): Promise<Undone | LibraryChanged> {
  const { db, jobs } = ports;
  const reads = undoReads(db, id);
  const [[run], before, read, topics, tags] = await db.batch([
    reads.run,
    reads.before,
    ...filingReads(db, inArray(items.id, reads.itemIds)),
  ]);

  if (run !== undefined && run.undoneAt !== null) return { kind: "undone", kept: run.kept };

  if (run === undefined || !run.open) return { kind: "missing" };

  const names = { topics: namesById(topics), tags: namesById(tags) };
  const rows = before.map(({ itemId, title, topicId, tagIds }) => {
    const old = namedWords({ topicId, tagIds: TagIds.parse(JSON.parse(tagIds)) }, names);

    return { id: itemId, title, topic: old.topic, tags: old.tags };
  });
  const wentBack = rows.map((row) => row.id);
  const { holds, writes } = filed(db, read, rows);
  const undone = await commit(
    db,
    {
      filed: written(writes),
      run: written(tidyingUndone(db, id, wentBack)),
      left: readAlone(reads.run),
    },
    and(holds, canBeUndone(id), showsLibrary(shown)),
  );

  if (undone !== null) {
    jobs.wake();

    return { kind: "undone", kept: undone.left[0]?.kept ?? 0 };
  }

  if (await libraryChanged(db, shown)) return LIBRARY_CHANGED;

  if (tries === 1) throw new Error("The library changed under each try to undo a tidying");

  return undoTidying(ports, id, shown, tries - 1);
}
