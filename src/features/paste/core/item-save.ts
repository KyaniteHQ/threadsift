import { eq } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { answeringRefusal, insertGuard } from "../../../core/kernel/guards.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { enqueueItemJobs } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/kernel/schema.ts";
import {
  guardedItemWrite,
  itemAt,
  knownItem,
  queuedRows,
  writeQueued,
} from "../../item/core/item-rows.ts";
import type { Around, Existing, Paste, Saved } from "../../item/core/item-rows.ts";
import { staleDigestCleared } from "../../item/core/settle.ts";
import { hasNoThread, ownerOf } from "../../thread/core/thread-store.ts";
import { withoutContent } from "./thread-requirements.ts";
import type { ContentPolicy } from "./thread-requirements.ts";
import { holdsNoItem, holdsShortAddress } from "./unresolved-save.ts";

export type { Existing, Paste, Saved } from "../../item/core/item-rows.ts";
export { type ShortLinkPaste, saveResolution, saveResolved } from "./short-link-save.ts";
export { saveUnresolved } from "./unresolved-save.ts";

export async function savedItem(
  ports: Ports,
  normalizedUrl: string,
  created: boolean,
): Promise<Saved> {
  const item = await itemAt(ports.db, normalizedUrl);

  await enqueueItemJobs(ports, item.id);

  return { kind: "saved", item, created };
}

export async function saveLinked(
  ports: Ports,
  paste: Readonly<Paste>,
  link: Readonly<Link>,
  existing: Existing,
): Promise<Saved | null> {
  const { db } = ports;

  const around: Around | undefined =
    existing === "keep" ? { guard: holdsNoItem(db, link.normalizedUrl), after: [] } : undefined;

  return (await writeQueued(ports, paste, link, around)) ?? knownItem(db, link.normalizedUrl);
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
  const stored = JSON.stringify(page);
  const { insert, rest } = await queuedRows(db, paste, link, stored);
  const writes = [
    staleDigestCleared(db, eq(items.normalizedUrl, normalizedUrl), stored),
    ...closeItemJobs(db, ownerOf(normalizedUrl).id),
    ...rest,
  ];

  const policyGuard =
    policy === "only-without-content"
      ? withoutContent(normalizedUrl)
      : link.source === "reddit"
        ? hasNoThread(normalizedUrl)
        : undefined;
  const shortLink = insertGuard(db, holdsShortAddress(db, normalizedUrl), "outcome");
  const inserted = await answeringRefusal(
    "outcome",
    () => guardedItemWrite(db, policyGuard, insert, [shortLink, ...writes]),
    LONG_SAVED_LINK,
  );

  if (inserted === LONG_SAVED_LINK || inserted === null) return inserted;

  return savedItem(ports, normalizedUrl, inserted.length > 0);
}
