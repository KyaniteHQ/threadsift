import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { itemAddressFor } from "../../../core/contract/link-place.ts";
import { needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { storedLink } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, readAlone } from "../../../core/library-hold/change.ts";
import { showsLibrary } from "../../../core/library-hold/library-identity.ts";
import { CLOSED, isClosed } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import {
  storedUnopened,
  tryStands,
  waitingLinkReplaced,
  waitingLinksRemoved,
  waitingStateRead,
} from "../../../core/waiting-links/waiting-rows.ts";
import type { LinkClaim } from "../../../core/waiting-links/waiting-rows.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import { REFUSED, refusedHost } from "./admission.ts";
import { holdsEveryItem, holdsNoItems } from "./item-held.ts";
import { alreadySaved, writeQueued } from "./item-queue.ts";
import type { Existing, Saved } from "./item-queue.ts";
import { heldRead, linksBegun } from "./links-held.ts";
import { openedLinks } from "./open-link.ts";
import type { Opening, UnsavedOpening } from "./open-link.ts";
import type { Overtaken, Refused, Unsaved } from "./paste-outcome.ts";
import { aliasRaised, holdsNoRival, recordAlias } from "./short-link-aliases.ts";

type Settled = Saved | Refused | Unsaved | Overtaken;

export type SaveResult = Settled | Closed;

export interface LinkPaste {
  readonly pasted: string;
  readonly digest?: SuppliedDigest | undefined;
  readonly existing: Existing;
  readonly addedByToken: number | null;
  readonly replaces?: string | undefined;
}

interface Unopenable {
  readonly paste: LinkPaste;
  readonly opening: UnsavedOpening;
}

const OVERTAKEN: Overtaken = { kind: "overtaken" };

const keyOf = ({ pasted }: LinkPaste): string => parseLink(pasted).normalizedUrl;

function replacedBy(paste: LinkPaste): ReadonlyArray<string> {
  const { replaces, addedByToken } = paste;
  const replaced =
    replaces === undefined || addedByToken !== null ? [] : [parseLink(replaces).normalizedUrl];

  return replaced.filter((old) => old !== keyOf(paste));
}

function takenFor(db: Database, paste: LinkPaste, link: Readonly<Link>, trying: LinkClaim): SQL {
  const key = keyOf(paste);
  const stands = tryStands(trying, [key, ...replacedBy(paste)]);

  return needsResolving(paste.pasted) ? sql`${stands} and ${holdsNoRival(db, key, link)}` : stands;
}

function saveAt(
  ports: Ports,
  paste: LinkPaste,
  { address, link }: { readonly address: string; readonly link: Readonly<Link> },
  trying: LinkClaim,
  standing: Readonly<SQL>,
): Promise<Saved | null> {
  const { db } = ports;
  const { pasted: originalUrl, digest, addedByToken } = paste;
  const key = keyOf(paste);

  return writeQueued(ports, { originalUrl, address, digest, addedByToken }, link, {
    guard: sql`${takenFor(db, paste, link, trying)} and ${standing}`,
    recorded: [
      ...(needsResolving(originalUrl) ? [recordAlias(db, key, address, link)] : []),
      waitingLinksRemoved(db, [key, ...replacedBy(paste)]),
    ],
  });
}

async function rememberedFor(
  db: Database,
  paste: LinkPaste,
  address: string,
  trying: LinkClaim,
): Promise<Saved | null> {
  const key = keyOf(paste);
  const link = await storedLink(db, address);
  const read = itemRead(db, { normalizedUrl: link.normalizedUrl });
  const remembered = await commit(
    db,
    {
      item: {
        before: [],
        writes: [
          aliasRaised(db, key, link),
          recordAlias(db, key, address, link),
          waitingLinksRemoved(db, [key, ...replacedBy(paste)]),
          read,
        ],
        read: (resultOf) => resultOf(read)[0],
      },
    },
    sql`${takenFor(db, paste, link, trying)} and ${holdsEveryItem(db, [link.normalizedUrl])}`,
  );

  return remembered === null ? null : alreadySaved(remembered.item);
}

function unopenedRow({ paste, opening: { state, address } }: Unopenable) {
  const { pasted, addedByToken } = paste;
  const typedUrl = itemAddressFor(pasted, "owner");
  const leadsTo = parseLink(address).normalizedUrl;

  return { normalizedUrl: keyOf(paste), leadsTo, typedUrl, state, addedByToken };
}

async function storeUnopened(
  { db }: Ports,
  links: ReadonlyArray<Unopenable>,
  trying: LinkClaim,
): Promise<ReadonlySet<string>> {
  if (links.length === 0) return new Set();

  const mark = crypto.randomUUID();
  const row = storedUnopened(
    db,
    trying,
    links.map((link) => unopenedRow(link)),
    mark,
  );
  const replaced = links.flatMap(({ paste }) =>
    replacedBy(paste).map((old) => ({ old, replacement: keyOf(paste), mark })),
  );
  const stored = await commit(
    db,
    {
      rows: {
        before: [],
        writes: [row, ...replaced.map((each) => waitingLinkReplaced(db, each))],
        read: (resultOf) => resultOf(row),
      },
    },
    tryStands(
      trying,
      replaced.map(({ old }) => old),
    ),
  );

  return new Set(stored?.rows.map(({ normalizedUrl }) => normalizedUrl));
}

async function settledElsewhere(
  { db }: Ports,
  paste: LinkPaste,
  address: string,
  trying: LinkClaim,
): Promise<SaveResult> {
  if (needsResolving(paste.pasted) && !needsResolving(address)) {
    const remembered = await rememberedFor(db, paste, address, trying);

    if (remembered !== null) return remembered;
  }

  const isSameLibrary = showsLibrary(trying.library);
  const found = await commit(db, { held: heldRead(db, [paste.pasted, address]) }, isSameLibrary);
  const [held] = found?.held.values() ?? [];
  const settled = await commit(
    db,
    {
      item: readAlone(itemRead(db, { normalizedUrl: held?.normalizedUrl ?? keyOf(paste) })),
      waiting: readAlone(waitingStateRead(db, keyOf(paste))),
    },
    isSameLibrary,
  );

  if (settled === null) return CLOSED;

  const state = settled.waiting[0]?.state;

  return (
    alreadySaved(settled.item[0]) ?? (state === undefined ? OVERTAKEN : { kind: "unsaved", state })
  );
}

export async function saveUnopened<Failed extends Unopenable>(
  ports: Ports,
  links: ReadonlyArray<Failed>,
  trying: LinkClaim,
): Promise<ReadonlyArray<readonly [Failed, Settled]> | Closed> {
  const isNewAndRefused = ({ paste, opening }: Unopenable): boolean =>
    opening.state === "refused" && !trying.claimed.has(keyOf(paste));
  const stored = await storeUnopened(
    ports,
    links.filter((link) => !isNewAndRefused(link)),
    trying,
  );
  const settled: Array<readonly [Failed, Settled]> = [];

  for (const link of links) {
    const { paste, opening } = link;

    if (isNewAndRefused(link)) settled.push([link, REFUSED]);
    else if (stored.has(keyOf(paste))) settled.push([link, opening]);
    else {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Only a link that another call settled meanwhile is read again.
      const elsewhere = await settledElsewhere(ports, paste, opening.address, trying);

      if (isClosed(elsewhere)) return elsewhere;

      settled.push([link, elsewhere]);
    }
  }

  return settled;
}

export async function saveOpened(
  ports: Ports,
  paste: LinkPaste,
  opening: Opening,
  trying: LinkClaim,
): Promise<SaveResult> {
  if (opening.kind === "unsaved") {
    const settled = await saveUnopened(ports, [{ paste, opening }], trying);

    return isClosed(settled) ? settled : (settled[0]?.[1] ?? OVERTAKEN);
  }

  const { address } = opening;
  const { pasted, existing } = paste;
  const link = needsResolving(pasted) ? await storedLink(ports.db, address) : parseLink(pasted);
  const standing =
    existing === "keep" ? holdsNoItems(ports.db, [link.normalizedUrl]) : evenIfOvertaken(sql`1`);

  return (
    (await saveAt(ports, paste, { address, link }, trying, standing)) ??
    settledElsewhere(ports, paste, address, trying)
  );
}

export async function saveItem(ports: Ports, paste: LinkPaste): Promise<SaveResult> {
  const { pasted } = paste;
  const refused = refusedHost(pasted);

  if (refused !== null) return refused;

  const { trying, held } = await linksBegun(ports.db, [pasted], replacedBy(paste));
  const link = held.get(keyOf(paste));

  if (link !== undefined) {
    const { address, normalizedUrl } = link;

    return (
      (await saveAt(
        ports,
        paste,
        { address, link },
        trying,
        holdsEveryItem(ports.db, [normalizedUrl]),
      )) ?? settledElsewhere(ports, paste, address, trying)
    );
  }

  const openingOf = await openedLinks(ports, [pasted], ports.config.openingRequestLimit);

  return saveOpened(ports, paste, openingOf(pasted), trying);
}
