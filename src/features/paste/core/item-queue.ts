import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { Link } from "../../../core/contract/links.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import type { ResultOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import { itemFound, itemRead } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { queuedGroup, queuedItem } from "../../item/core/pasted-item.ts";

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

export type RunLink =
  | {
      readonly kind: "new";
      readonly paste: Omit<Paste, "addedByToken">;
      readonly link: Readonly<Link>;
    }
  | { readonly kind: "held" | "repeated"; readonly normalizedUrl: string };

interface RunEntry {
  readonly outcome: "added" | "known";
  readonly item: ListedItemRow;
}

function knownRead(db: Database, normalizedUrls: ReadonlyArray<string>) {
  const read = itemRead(db, { normalizedUrls });

  return {
    before: [],
    writes: normalizedUrls.length === 0 ? [] : [read],
    read: (resultOf: ResultOf) => (normalizedUrls.length === 0 ? [] : resultOf(read)),
  };
}

export async function writeRun(
  ports: Ports,
  run: ReadonlyArray<RunLink>,
  addedByToken: number | null,
  guard: Readonly<SQLWrapper>,
): Promise<ReadonlyArray<RunEntry> | null> {
  const { db } = ports;
  const pastes = run.filter((each) => each.kind === "new");
  const known = run.flatMap((each) => (each.kind === "new" ? [] : [each.normalizedUrl]));
  const saved = await commit(
    db,
    {
      run: sequence({
        group: queuedGroup(db, addedByToken, pastes),
        known: knownRead(db, known),
      }),
    },
    guard,
  );

  if (saved === null) return null;

  const { group, known: rows } = saved.run;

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
