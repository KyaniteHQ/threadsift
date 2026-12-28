import { and, eq, sql } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { enqueueRows, openItemJobs } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken, answeringRefusal, insertGuard } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { hasNoThread, holdsNoContent } from "../../item/core/address-conditions.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { queuedPage } from "../../item/core/pasted-item.ts";
import { foundItem, knownItem, writeQueued, writeRun } from "./item-queue.ts";
import type { Around, Existing, Paste, RunLink, Saved } from "./item-queue.ts";
import type { ContentPolicy } from "./thread-requirements.ts";
import { holdsEveryItem, holdsNoItem, holdsNoItems, holdsShortAddress } from "./unresolved-save.ts";

interface Shown {
  readonly item: ListedItemRow | undefined;
  readonly open: OpenedJobs;
}

function shownReads(db: Database, normalizedUrl: string) {
  const itemId = db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.normalizedUrl, normalizedUrl));

  return [itemRead(db, { normalizedUrl }), openItemJobs(db, itemId)] as const;
}

function shownItem(db: Database, normalizedUrl: string): Change<Shown> {
  const reads = shownReads(db, normalizedUrl);
  const [read, open] = reads;

  return {
    before: [],
    writes: reads,
    read: (resultOf) => ({ item: resultOf(read)[0], open: resultOf(open) }),
  };
}

async function savedAs(
  ports: Ports,
  normalizedUrl: string,
  { item, open }: Readonly<Shown>,
  created: boolean,
): Promise<Saved> {
  await enqueueRows(ports, open);

  return { kind: "saved", item: foundItem(item, normalizedUrl), created };
}

export async function savedItem(
  ports: Ports,
  normalizedUrl: string,
  created: boolean,
): Promise<Saved> {
  const [[item], open] = await ports.db.batch(shownReads(ports.db, normalizedUrl));

  return savedAs(ports, normalizedUrl, { item, open }, created);
}

export async function saveLinked(
  ports: Ports,
  paste: Readonly<Paste>,
  link: Readonly<Link>,
  existing: Existing,
): Promise<Saved | null> {
  const { db } = ports;

  const around: Around | undefined =
    existing === "keep" ? { guard: holdsNoItem(db, link.normalizedUrl) } : undefined;

  return (await writeQueued(ports, paste, link, around)) ?? knownItem(db, link.normalizedUrl);
}

export function saveRun(
  ports: Ports,
  run: ReadonlyArray<RunLink>,
  addedByToken: number | null,
): ReturnType<typeof writeRun> {
  const { db } = ports;
  const added = run.flatMap((each) => (each.kind === "new" ? [each.link.normalizedUrl] : []));
  const held = run.flatMap((each) => (each.kind === "held" ? [each.normalizedUrl] : []));
  const unchanged = and(
    holdsNoItems(db, added),
    held.length === 0 ? evenIfOvertaken(sql`1`) : holdsEveryItem(db, held),
  );

  return answeringRefusal(
    "budget",
    () => writeRun(ports, run, addedByToken, sql`${unchanged}`),
    null,
  );
}

export const LONG_SAVED_LINK = "long-saved-link";

export async function savePaged(
  ports: Ports,
  paste: Readonly<Paste>,
  link: Readonly<Link>,
  page: Readonly<SuppliedPage>,
  policy: ContentPolicy,
): Promise<Saved | null | typeof LONG_SAVED_LINK> {
  const { db } = ports;
  const { normalizedUrl } = link;
  const policyGuard =
    policy === "only-without-content"
      ? holdsNoContent(normalizedUrl)
      : link.source === "reddit"
        ? hasNoThread(normalizedUrl)
        : evenIfOvertaken(sql`1`);
  const shortLink = insertGuard(db, holdsShortAddress(db, normalizedUrl), "outcome");
  const saving = sequence({
    page: queuedPage(db, paste, link, JSON.stringify(page)),
    shortLink: written([shortLink]),
    shown: shownItem(db, normalizedUrl),
  });
  const saved = await answeringRefusal(
    "outcome",
    () => commit(db, { saving }, policyGuard),
    LONG_SAVED_LINK,
  );

  if (saved === LONG_SAVED_LINK || saved === null) return saved;

  return savedAs(ports, normalizedUrl, saved.saving.shown, saved.saving.page.created);
}
