import { itemAddressFor } from "../../../core/contract/link-place.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/kernel/schema.ts";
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
  }: Readonly<{
    link: Readonly<Link>;
    originalUrl: string;
    savedAt: number;
    addedByToken: number | null;
    fetched?: Readonly<Settled> | undefined;
  }>,
) {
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
    guarded: [dailyBudgetGuard(db, { addedByToken, normalizedUrl, savedAt }), inserted] as const,
    inserted,
  };
}
