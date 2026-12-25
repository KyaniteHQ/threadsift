import type { SQL } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";

export function renamedItem(
  db: Database,
  where: SQL,
  { normalizedUrl, kind, source }: Readonly<Link>,
) {
  return db.update(items).set({ normalizedUrl, kind, source }).where(where);
}

export function postTextFilesMissing(db: Database, missing: SQL) {
  return db.update(items).set({ postTextKey: null, articleWords: null }).where(missing);
}
