import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { itemAddressFor } from "../../../core/contract/link-place.ts";
import { needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoOtherItem, holdsNoSpelling, storedLink } from "../../../core/kernel/link-naming.ts";
import type { HeldLink } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, readAlone } from "../../../core/library-hold/change.ts";
import { showsLibrary } from "../../../core/library-hold/library-identity.ts";
import { CLOSED, isClosed } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import {
  storedUnopened,
  tryStands,
  waitingKeyOf,
  waitingLinkReplaced,
  waitingLinksRemoved,
  waitingStateRead,
} from "../../../core/waiting-links/waiting-rows.ts";
import type { LinkClaim } from "../../../core/waiting-links/waiting-rows.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import { REFUSED, refusedHost } from "./admission.ts";
import { holdsEveryItem } from "./item-held.ts";
import { alreadySaved, writeQueued } from "./item-queue.ts";
import type { Existing, Saved } from "./item-queue.ts";
import { heldRead, linksBegun } from "./links-held.ts";
import { openedLink, openedLinks } from "./open-link.ts";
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

function replacedAddress({ replaces, addedByToken }: LinkPaste): ReadonlyArray<string> {
  return replaces === undefined || addedByToken !== null ? [] : [replaces];
}

function replacedElsewhere(paste: LinkPaste): ReadonlyArray<string> {
  return replacedAddress(paste).filter((old) => parseLink(old).normalizedUrl !== keyOf(paste));
}

function waitingEnded(db: Database, paste: LinkPaste) {
  return waitingLinksRemoved(db, [paste.pasted, ...replacedAddress(paste)]);
}

function takesAlias({ pasted }: LinkPaste, { normalizedUrl }: Readonly<Link>): boolean {
  return needsResolving(pasted) && normalizedUrl !== parseLink(pasted).normalizedUrl;
}

function takenFor(db: Database, paste: LinkPaste, link: Readonly<Link>, trying: LinkClaim): SQL {
  const key = keyOf(paste);
  const stands = tryStands(trying, [
    key,
    ...replacedElsewhere(paste).map((old) => parseLink(old).normalizedUrl),
  ]);

  return takesAlias(paste, link) ? sql`${stands} and ${holdsNoRival(db, key, link)}` : stands;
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
      ...(takesAlias(paste, link) ? [recordAlias(db, key, address, link)] : []),
      waitingEnded(db, paste),
    ],
  });
}

async function heldAsIs(
  db: Database,
  paste: LinkPaste,
  { address, link }: { readonly address: string; readonly link: Readonly<Link> },
  trying: LinkClaim,
): Promise<Saved | null> {
  const key = keyOf(paste);
  const aliased = takesAlias(paste, link)
    ? [aliasRaised(db, key, link), recordAlias(db, key, address, link)]
    : [];
  const read = itemRead(db, { normalizedUrl: link.normalizedUrl });
  const remembered = await commit(
    db,
    {
      item: {
        before: [],
        writes: [...aliased, waitingEnded(db, paste), read],
        read: (resultOf) => resultOf(read)[0],
      },
    },
    sql`${takenFor(db, paste, link, trying)} and ${holdsEveryItem(db, [link.normalizedUrl])}`,
  );

  return remembered === null ? null : alreadySaved(remembered.item);
}

async function heldElsewhere(
  db: Database,
  paste: LinkPaste,
  held: HeldLink,
  trying: LinkClaim,
): Promise<Saved | null> {
  const saved = await heldAsIs(db, paste, { address: held.normalizedUrl, link: held }, trying);

  return saved === null ? null : { ...saved, unchanged: true };
}

function unopenedRow({ paste, opening: { state, address } }: Unopenable, trying: LinkClaim) {
  const { pasted, addedByToken } = paste;
  const typedUrl = itemAddressFor(pasted, "owner");
  const leadsTo = parseLink(address).normalizedUrl;

  return {
    normalizedUrl: waitingKeyOf(trying, keyOf(paste)),
    leadsTo,
    typedUrl,
    state,
    addedByToken,
  };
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
    links.map((link) => unopenedRow(link, trying)),
    mark,
  );
  const replaced = links.flatMap(({ paste }) =>
    replacedElsewhere(paste).map((old) => ({ old, replacement: paste.pasted, mark })),
  );
  const stored = await commit(
    db,
    {
      rows: {
        before: [],
        writes: [row, ...replaced.map((each) => waitingLinkReplaced(db, trying, each))],
        read: (resultOf) => resultOf(row),
      },
    },
    tryStands(
      trying,
      replaced.map(({ old }) => parseLink(old).normalizedUrl),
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
    const link = await storedLink(db, address);
    const remembered = await heldAsIs(db, paste, { address, link }, trying);

    if (remembered !== null) return remembered;
  }

  const isSameLibrary = showsLibrary(trying.library);
  const found = await commit(db, { held: heldRead(db, [paste.pasted, address]) }, isSameLibrary);
  const [held] = found?.held.values() ?? [];

  if (held?.isOtherSpelling === true) {
    const saved = await heldElsewhere(db, paste, held, trying);

    if (saved !== null) return saved;
  }

  const settled = await commit(
    db,
    {
      item: readAlone(itemRead(db, { normalizedUrl: held?.normalizedUrl ?? keyOf(paste) })),
      waiting: readAlone(waitingStateRead(db, paste.pasted)),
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
    opening.state === "refused" && !trying.claimed.has(waitingKeyOf(trying, keyOf(paste)));
  const stored = await storeUnopened(
    ports,
    links.filter((link) => !isNewAndRefused(link)),
    trying,
  );
  const settled: Array<readonly [Failed, Settled]> = [];

  for (const link of links) {
    const { paste, opening } = link;

    if (isNewAndRefused(link)) settled.push([link, REFUSED]);
    else if (stored.has(waitingKeyOf(trying, keyOf(paste)))) settled.push([link, opening]);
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
  const reached = needsResolving(pasted) ? await storedLink(ports.db, address) : parseLink(pasted);
  const link = openedLink(reached, opening);
  const standing =
    existing === "keep"
      ? holdsNoSpelling(ports.db, [link.normalizedUrl])
      : holdsNoOtherItem(ports.db, { ...link, address });

  return (
    (await saveAt(ports, paste, { address, link }, trying, standing)) ??
    settledElsewhere(ports, paste, address, trying)
  );
}

export async function saveItem(ports: Ports, paste: LinkPaste): Promise<SaveResult> {
  const { pasted } = paste;
  const refused = refusedHost(pasted);

  if (refused !== null) return refused;

  const { trying, held } = await linksBegun(ports.db, [pasted], replacedAddress(paste));
  const link = held.get(keyOf(paste));

  if (link?.isOtherSpelling === true) {
    return (
      (await heldElsewhere(ports.db, paste, link, trying)) ??
      settledElsewhere(ports, paste, link.address, trying)
    );
  }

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
