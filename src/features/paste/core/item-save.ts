import type { Link } from "../../../core/contract/links.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { enqueueItemJobs } from "../../../core/jobs/job-rows.ts";
import { answeringRefusal, insertGuard } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import { hasNoThread, holdsNoContent } from "../../item/core/address-conditions.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { queuedPage } from "../../item/core/pasted-item.ts";
import { itemAt, knownItem, writeNewTogether, writeQueued } from "./item-queue.ts";
import type { Around, Existing, Paste, Saved } from "./item-queue.ts";
import type { ContentPolicy } from "./thread-requirements.ts";
import { holdsNoItem, holdsNoItems, holdsShortAddress } from "./unresolved-save.ts";

export type { Existing, Paste, Saved } from "./item-queue.ts";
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
    existing === "keep" ? { guard: holdsNoItem(db, link.normalizedUrl) } : undefined;

  return (await writeQueued(ports, paste, link, around)) ?? knownItem(db, link.normalizedUrl);
}

export function saveNewTogether(
  ports: Ports,
  pastes: Parameters<typeof writeNewTogether>[1],
  addedByToken: number | null,
): Promise<ReadonlyArray<ListedItemRow> | null> {
  const keys = pastes.map(({ link }) => link.normalizedUrl);

  return answeringRefusal(
    "budget",
    () => writeNewTogether(ports, pastes, addedByToken, holdsNoItems(ports.db, keys)),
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
        : undefined;
  const shortLink = insertGuard(db, holdsShortAddress(db, normalizedUrl), "outcome");
  const saving = sequence({
    page: queuedPage(db, paste, link, JSON.stringify(page)),
    shortLink: written([shortLink]),
  });
  const saved = await answeringRefusal(
    "outcome",
    () => commit(db, { saving }, policyGuard),
    LONG_SAVED_LINK,
  );

  if (saved === LONG_SAVED_LINK || saved === null) return saved;

  return savedItem(ports, normalizedUrl, saved.saving.page.created);
}
