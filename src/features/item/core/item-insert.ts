import { itemAddressFor } from "../../../core/contract/link-place.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { dailyBudgetGuard } from "../../access/core/agent-token-budget.ts";
import type { Settled } from "./settle.ts";

export function itemInsert(
  db: Database,
  {
    link: { source, kind, normalizedUrl },
    originalUrl,
    savedAt,
    addedByToken,
    fetched,
    budgetCheckedAfter = false,
  }: Readonly<{
    link: Readonly<Link>;
    originalUrl: string;
    savedAt: number;
    addedByToken: number | null;
    fetched?: Readonly<Settled> | undefined;
    budgetCheckedAfter?: boolean;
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
    writes: budgetCheckedAfter
      ? [inserted]
      : [dailyBudgetGuard(db, { addedByToken, normalizedUrl, savedAt }), inserted],
    read: (resultOf) => resultOf(inserted).length > 0,
  };
}
