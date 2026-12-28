import { itemAddressFor } from "../../../core/contract/link-place.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import { addedWithinBudget } from "../../access/core/agent-token-budget.ts";
import type { Settled } from "./settle.ts";

export function itemInsert(
  db: Database,
  {
    link: { source, kind, normalizedUrl },
    originalUrl,
    savedAt,
    addedByToken,
    fetched,
    inGroup = false,
  }: Readonly<Pick<ItemRow, "originalUrl" | "savedAt" | "addedByToken">> &
    Readonly<{
      link: Readonly<Link>;
      fetched?: Readonly<Settled> | undefined;
      inGroup?: boolean;
    }>,
): Change<boolean> {
  const inserted = db
    .insert(items)
    .values({
      source,
      kind,
      normalizedUrl,
      originalUrl: itemAddressFor(originalUrl, "owner"),
      savedAt,
      addedByToken,
      ...fetched,
    })
    .onConflictDoNothing({ target: items.normalizedUrl })
    .returning({ id: items.id });

  return {
    before: [],
    writes: inGroup
      ? [inserted]
      : addedWithinBudget(db, { addedByToken, normalizedUrl, savedAt }, inserted),
    read: (resultOf) => resultOf(inserted).length > 0,
  };
}
