import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { items } from "../../../core/schema/schema.ts";
import { holdsCapturedPage } from "./captured-page.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";
import { ownerOf } from "./thread-store.ts";

export function holdsNoContent(normalizedUrl: string): SQL {
  const { id } = ownerOf(normalizedUrl);

  return sql`not exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl} and ${HOLDS_CONTENT})
    and not ${holdsCapturedPage(id)}`;
}
