import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { Link } from "../../../core/contract/links.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, eachOf, sequence, written } from "../../../core/library-hold/change.ts";
import { budgetKeptGuard } from "../../access/core/agent-token-budget.ts";
import { itemFound } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { queuedItem } from "../../item/core/pasted-item.ts";

type Statements = ReadonlyArray<BatchItem<"sqlite">>;

export type Existing = "refresh" | "keep";

export interface Saved {
  readonly kind: "saved";
  readonly item: ListedItemRow;
  readonly created: boolean;
}

export interface Paste {
  readonly originalUrl: string;
  readonly address: string;
  readonly digest: Digest | undefined;
  readonly addedByToken: number | null;
}

export function foundItem(item: ListedItemRow | undefined, normalizedUrl: string): ListedItemRow {
  if (item === undefined) {
    throw new Error(`Item ${normalizedUrl} was neither inserted nor found`);
  }

  return item;
}

export async function itemAt(db: Database, normalizedUrl: string): Promise<ListedItemRow> {
  return foundItem(await itemFound(db, { normalizedUrl }), normalizedUrl);
}

export async function knownItem(db: Database, normalizedUrl: string): Promise<Saved | null> {
  const item = await itemFound(db, { normalizedUrl });

  return item === undefined ? null : { kind: "saved", item, created: false };
}

export interface Around {
  readonly guard: Readonly<SQLWrapper>;
  readonly promoted?: Statements;
  readonly recorded?: Statements;
}

export async function writeQueued(
  ports: Ports,
  paste: Readonly<Paste>,
  link: Readonly<Link>,
  around?: Readonly<Around>,
): Promise<Saved | null> {
  const { db } = ports;
  const saved = await commit(
    db,
    {
      paste: sequence({
        promoted: written(around?.promoted ?? []),
        inserted: queuedItem(db, paste, link),
        recorded: written(around?.recorded ?? []),
      }),
    },
    around?.guard,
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

export async function writeNewTogether(
  ports: Ports,
  pastes: ReadonlyArray<Readonly<{ paste: Omit<Paste, "addedByToken">; link: Link }>>,
  addedByToken: number | null,
  guard: Readonly<SQLWrapper>,
): Promise<ReadonlyArray<ListedItemRow> | null> {
  const { db } = ports;
  const groupSavedAt = Date.now();
  const budget = addedByToken === null ? [] : [budgetKeptGuard(db, addedByToken, groupSavedAt)];
  const saved = await commit(
    db,
    {
      group: sequence({
        pastes: eachOf(
          pastes.map(({ paste, link }) =>
            queuedItem(db, { ...paste, addedByToken, groupSavedAt }, link),
          ),
        ),
        budget: written(budget),
      }),
    },
    guard,
  );

  if (saved === null) return null;

  await enqueueRows(
    ports,
    saved.group.pastes.flatMap(({ queued }) => queued.opened),
  );

  return pastes.map(({ link: { normalizedUrl } }, at) =>
    foundItem(saved.group.pastes[at]?.queued.item, normalizedUrl),
  );
}
