import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import type { Link } from "../../../core/contract/links.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { waitingLinksRemoved } from "../../../core/waiting-links/waiting-rows.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { queuedGroup, queuedItem } from "../../item/core/pasted-item.ts";
import type { Pasted } from "../../item/core/pasted-item.ts";

type Statements = ReadonlyArray<BatchItem<"sqlite">>;

export type Existing = "refresh" | "keep";

export interface Saved {
  readonly kind: "saved";
  readonly item: ListedItemRow;
  readonly created: boolean;
  readonly unchanged?: true;
}

export interface Paste extends Pasted {
  readonly digest: SuppliedDigest | undefined;
}

export function foundItem(item: ListedItemRow | undefined, normalizedUrl: string): ListedItemRow {
  if (item === undefined) {
    throw new Error(`Item ${normalizedUrl} was neither inserted nor found`);
  }

  return item;
}

export function alreadySaved(item: ListedItemRow | undefined): Saved | null {
  return item === undefined ? null : { kind: "saved", item, created: false };
}

export interface Around {
  readonly guard?: Readonly<SQLWrapper>;
  readonly recorded: Statements;
}

export async function writeQueued(
  ports: Ports,
  paste: Readonly<Paste>,
  link: Readonly<Link>,
  around: Readonly<Around>,
): Promise<Saved | null> {
  const { db } = ports;
  const saved = await commit(
    db,
    {
      paste: sequence({
        inserted: queuedItem(db, paste, link),
        recorded: written(around.recorded),
      }),
    },
    around.guard,
  );

  if (saved === null) return null;

  const { created, queued } = saved.paste.inserted;

  await enqueueRows(ports, queued.opened);

  return {
    kind: "saved",
    item: foundItem(queued.item, link.normalizedUrl),
    created,
  };
}

export type RunLink =
  | {
      readonly kind: "new";
      readonly paste: Omit<Paste, "addedByToken">;
      readonly link: Readonly<Link>;
    }
  | {
      readonly kind: "held" | "repeated";
      readonly address: string;
      readonly normalizedUrl: string;
    };

export interface RunEntry {
  readonly outcome: "added" | "known";
  readonly item: ListedItemRow;
}

export function knownItems(
  db: Database,
  known: ReadonlyArray<Readonly<{ address: string; normalizedUrl: string }>>,
): Change<ReadonlyArray<ListedItemRow>> {
  if (known.length === 0) return { before: [], writes: [], read: () => [] };

  const ended = waitingLinksRemoved(
    db,
    known.map(({ address }) => address),
  );
  const read = itemRead(db, { normalizedUrls: known.map(({ normalizedUrl }) => normalizedUrl) });

  return { before: [], writes: [ended, read], read: (resultOf) => resultOf(read) };
}

export async function writeRun(
  ports: Ports,
  run: ReadonlyArray<RunLink>,
  addedByToken: number | null,
  guard: Readonly<SQLWrapper>,
): Promise<ReadonlyArray<RunEntry> | null> {
  const { db } = ports;
  const pastes = run.filter((each) => each.kind === "new");
  const known = run.filter((each) => each.kind !== "new");
  const saved = await commit(
    db,
    { group: queuedGroup(db, addedByToken, pastes), known: knownItems(db, known) },
    guard,
  );

  if (saved === null) return null;

  const { group, known: rows } = saved;

  await enqueueRows(
    ports,
    group.flatMap(({ queued }) => queued.opened),
  );

  const byUrl = new Map(
    [...rows, ...group.flatMap(({ queued }) => queued.item ?? [])].map((item) => [
      item.normalizedUrl,
      item,
    ]),
  );

  return run.map((each) => {
    const isNew = each.kind === "new";
    const normalizedUrl = isNew ? each.link.normalizedUrl : each.normalizedUrl;

    return {
      outcome: isNew ? "added" : "known",
      item: foundItem(byUrl.get(normalizedUrl), normalizedUrl),
    };
  });
}
