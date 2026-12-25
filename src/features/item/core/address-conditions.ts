import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { items } from "../../../core/schema/schema.ts";
import { holdsCapturedPage } from "./captured-page.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";
import { noThreadFor } from "./thread-generation.ts";
import { ownerOf } from "./thread-store.ts";

export function holdsNoContent(normalizedUrl: string): SQL {
  const { id } = ownerOf(normalizedUrl);

  return sql`not exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl} and ${HOLDS_CONTENT})
    and not ${holdsCapturedPage(id)}`;
}

export function holdsNoThread(db: Database, itemId: number): Promise<boolean> {
  return guardHolds(db, noThreadFor(itemId));
}

export function hasNoThread(normalizedUrl: string): SQL {
  return noThreadFor(ownerOf(normalizedUrl).id);
}

export function awaitsThread(normalizedUrl: string): SQL {
  return sql`exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl}) and ${hasNoThread(normalizedUrl)}`;
}

export function itemIdAt(normalizedUrl: string): Readonly<SQLWrapper> {
  return ownerOf(normalizedUrl).id;
}
