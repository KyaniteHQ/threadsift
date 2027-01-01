import { eq, sql } from "drizzle-orm";

import type { TextChange } from "../../../core/contract/pasted-text-contract.ts";
import { digestWithdrawn } from "../../../core/digest-state/digest-withdraw.ts";
import { DROP_SUPPLIED, KEEP_SUPPLIED } from "../../../core/digest-state/supplied-digest.ts";
import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import { NO_FILES } from "../../../core/jobs/job-outcome.ts";
import type { AnchoredOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows, openItemJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { commit, readAlone, written } from "../../../core/library-hold/change.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { itemRevisions, items } from "../../../core/schema/schema.ts";
import { relatedWithdrawn } from "../../related/core/related-links-dropped.ts";
import { HOLDS_POST } from "./holds-content.ts";
import { atRevision, revisionOf, revisionRead } from "./item-revision-read.ts";
import { digestPartsDropped, postHighlightsDropped } from "./item-withdrawal.ts";
import { madePictureDropped } from "./media-removal.ts";
import { storedSequence } from "./publish-sequence.ts";
import { ownerOfItem } from "./thread-store.ts";
import { leftOutPostsCleared } from "./x-post-rows.ts";

type StoredText =
  | { readonly kind: "stored"; readonly itemRevision: number }
  | { readonly kind: "no-item" | "not-reddit" | "changed" }
  | LibraryChanged
  | Closed;

export async function storePastedText(
  ports: JobPorts,
  itemId: number,
  change: Readonly<TextChange>,
  shown: ShownLibrary,
): Promise<StoredText> {
  const stored = await whileOpen(() => storedText(ports, itemId, change, shown));

  return unlessChangedWhileHeld(ports.db, shown, stored);
}

type Current = Awaited<ReturnType<typeof currentText>>[number];

function currentText(db: Database, itemId: number, text: string | null) {
  return db
    .select({
      source: items.source,
      same: sql<boolean>`${items.postText} is ${text}`.mapWith(Boolean),
      generation: items.generation,
      revision: itemRevisions.revision,
      supplied: sql<number>`${HOLDS_POST}`.mapWith((held) =>
        held === 1 ? DROP_SUPPLIED : KEEP_SUPPLIED,
      ),
    })
    .from(items)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
    .where(eq(items.id, itemId));
}

async function readyFor(
  db: Database,
  itemId: number,
  { text, revision }: Readonly<TextChange>,
  shown: ShownLibrary,
): Promise<StoredText | { readonly kind: "ready"; readonly current: Current }> {
  const [[current], identity] = await db.batch([currentText(db, itemId, text), libraryRead(db)]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  if (current === undefined) return { kind: "no-item" };

  if (current.source !== "reddit") return { kind: "not-reddit" };

  if (current.same) return { kind: "stored", itemRevision: current.revision };

  return current.revision === revision ? { kind: "ready", current } : { kind: "changed" };
}

function textOutcome(
  db: Database,
  itemId: number,
  text: string | null,
  current: Readonly<Current>,
): Promise<AnchoredOutcome> {
  return storedSequence(
    db,
    { where: eq(items.id, itemId), owner: ownerOfItem(itemId) },
    {
      fields: { source: "reddit", postText: text, topicId: null, reason: null },
      postText: text,
      supplied: KEEP_SUPPLIED,
      compared: { at: current.generation, same: false, digestKept: false },
      digestsAgain: true,
      nodes: undefined,
      closing: closeMatchingJobs(db, { kind: "digest", itemId }),
      beforeParts: [
        digestPartsDropped(db, itemId),
        ...(text === null
          ? [...postHighlightsDropped(db, itemId), madePictureDropped(db, itemId)]
          : []),
      ],
      afterParts: [],
      files: NO_FILES,
    },
    () => textOutcome(db, itemId, text, current),
  );
}

async function storedText(
  ports: JobPorts,
  itemId: number,
  change: Readonly<TextChange>,
  shown: ShownLibrary,
): Promise<StoredText> {
  const { db } = ports;
  const ready = await readyFor(db, itemId, change, shown);

  if (ready.kind !== "ready") return ready;

  const outcome = await textOutcome(db, itemId, change.text, ready.current);
  const saved = await commit(
    db,
    {
      digest: digestWithdrawn(db, itemId, ready.current.supplied),
      related: relatedWithdrawn(db, itemId),
      text: written([leftOutPostsCleared(db, itemId), ...outcome.writes]),
      revised: readAlone(revisionRead(db, itemId)),
      open: readAlone(openItemJobs(db, sql`${itemId}`)),
    },
    sql`${showsLibrary(shown)} and ${atRevision(itemId, change.revision)} and ${outcome.precondition.holds}`,
  );

  if (saved === null) {
    const now = await readyFor(db, itemId, change, shown);

    return now.kind === "ready" ? { kind: "changed" } : now;
  }

  await enqueueRows(ports, saved.open);

  return { kind: "stored", itemRevision: revisionOf(itemId, saved.revised) };
}
