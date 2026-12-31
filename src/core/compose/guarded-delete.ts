import { sql } from "drizzle-orm";

import { sessionIsLive } from "../../features/access/core/sessions.ts";
import { atRevision } from "../../features/item/core/item-revision-read.ts";
import { itemRead } from "../../features/item/core/item-selection.ts";
import type { ListedItemRow } from "../../features/item/core/item-selection.ts";
import { ITEM_CHANGED_CODE, TOO_EARLY_CODE, TOO_LATE_CODE } from "../contract/access-contract.ts";
import { DELETE_BOUND_MS } from "../contract/guarded-delete-contract.ts";
import type { RaisedRevision } from "../contract/guarded-delete-contract.ts";
import type { Ports } from "../kernel/ports.ts";
import { DATABASE_NOW } from "../kernel/sql-expressions.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
} from "../library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../library-hold/library-identity.ts";
import { deletedWhile } from "./delete-item.ts";

export interface DeletePress {
  readonly itemRevision: number;
  readonly notAfter: number;
  readonly sessionId: string;
}

type GuardedDelete =
  | { readonly kind: "deleted"; readonly raised: ReadonlyArray<RaisedRevision> }
  | { readonly kind: "gone" | "signed-out" }
  | {
      readonly kind: typeof ITEM_CHANGED_CODE | typeof TOO_LATE_CODE | typeof TOO_EARLY_CODE;
      readonly item: ListedItemRow;
    }
  | LibraryChanged;

export async function deleteItemAt(
  ports: Readonly<Pick<Ports, "crypto" | "db" | "jobs">>,
  id: number,
  { itemRevision, notAfter, sessionId }: Readonly<DeletePress>,
  shown: ShownLibrary,
): Promise<GuardedDelete> {
  const { crypto, db } = ports;
  const live = sessionIsLive(crypto, sessionId, DATABASE_NOW);
  const late = sql`${DATABASE_NOW} > ${notAfter}`;
  const deleted = await deletedWhile(
    ports,
    id,
    sql`${showsLibrary(shown)} and ${atRevision(id, itemRevision)} and ${live} and not (${late}) and ${notAfter} <= ${DATABASE_NOW} + ${DELETE_BOUND_MS}`,
  );

  if (deleted !== null) {
    return deleted.found ? { kind: "deleted", raised: deleted.raised } : { kind: "gone" };
  }

  const [identity, [press], [item]] = await db.batch([
    libraryRead(db),
    db
      .select({
        live: sql<boolean>`${live}`.mapWith(Boolean).as("live"),
        late: sql<boolean>`${late}`.mapWith(Boolean).as("late"),
      })
      .from(sql`(select 1)`),
    itemRead(db, { id }),
  ]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;
  if (press?.live !== true) return { kind: "signed-out" };
  if (item === undefined) return { kind: "gone" };
  if (item.revision !== itemRevision) return { kind: ITEM_CHANGED_CODE, item };

  return { kind: press.late ? TOO_LATE_CODE : TOO_EARLY_CODE, item };
}
