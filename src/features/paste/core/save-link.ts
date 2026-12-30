import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { storedLink } from "../../../core/kernel/link-naming.ts";
import type { HeldLink } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit } from "../../../core/library-hold/change.ts";
import { libraryChanged } from "../../../core/library-hold/library-identity.ts";
import { CLOSED, isClosed } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import {
  storedUnopened,
  tryStands,
  waitingLinksRemoved,
  waitingStateAt,
} from "../../../core/waiting-links/waiting-rows.ts";
import type { LinkClaim } from "../../../core/waiting-links/waiting-rows.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import { REFUSED, refusedHost } from "./admission.ts";
import { holdsEveryItem, holdsNoItems } from "./item-held.ts";
import { alreadySaved, knownItem, writeQueued } from "./item-queue.ts";
import type { Existing, Saved } from "./item-queue.ts";
import { linksBegun, linksHeld } from "./links-held.ts";
import { openedLinks } from "./open-link.ts";
import type { Opened, Opening, UnsavedOpening } from "./open-link.ts";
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

const replacedBy = ({ replaces, addedByToken }: LinkPaste): ReadonlyArray<string> =>
  replaces === undefined || addedByToken !== null ? [] : [parseLink(replaces).normalizedUrl];

function saveHeld(ports: Ports, paste: LinkPaste, held: HeldLink): Promise<Saved | null> {
  const { pasted, digest, existing, addedByToken } = paste;

  if (existing === "keep") return knownItem(ports.db, held.normalizedUrl);

  return writeQueued(
    ports,
    { originalUrl: pasted, address: held.address, digest, addedByToken },
    held,
    { recorded: [waitingLinksRemoved(ports.db, [keyOf(paste), ...replacedBy(paste)])] },
  );
}

async function rememberedFor(
  db: Database,
  shortLink: string,
  address: string,
  link: Readonly<Link>,
  stands: Readonly<SQL>,
): Promise<Saved | null> {
  const read = itemRead(db, { normalizedUrl: link.normalizedUrl });
  const remembered = await commit(
    db,
    {
      item: {
        before: [],
        writes: [
          aliasRaised(db, shortLink, link),
          ...recordAlias(db, shortLink, address, link),
          read,
        ],
        read: (resultOf) => resultOf(read)[0],
      },
    },
    sql`${stands} and ${holdsEveryItem(db, [link.normalizedUrl])}`,
  );

  return remembered === null ? null : alreadySaved(remembered.item);
}

export async function saveExisting(
  ports: Ports,
  paste: LinkPaste,
  { address }: Opened,
  trying: LinkClaim,
): Promise<Saved | null> {
  const { db } = ports;
  const { pasted, digest, existing, addedByToken } = paste;
  const key = keyOf(paste);
  const replaced = replacedBy(paste);
  const isShort = needsResolving(pasted);
  const link = isShort ? await storedLink(db, address) : parseLink(pasted);
  const always = evenIfOvertaken(sql`1`);
  const stands = sql`${tryStands(trying, [key, ...replaced])} and ${isShort ? holdsNoRival(db, key, link) : always}`;
  const absent = existing === "keep" ? holdsNoItems(db, [link.normalizedUrl]) : always;
  const added = await writeQueued(
    ports,
    { originalUrl: pasted, address, digest, addedByToken },
    link,
    {
      guard: sql`${stands} and ${absent}`,
      recorded: [
        ...(isShort ? recordAlias(db, key, address, link) : []),
        ...replaced.map((old) => waitingLinksRemoved(db, [old])),
      ],
    },
  );

  return added === null && isShort && existing === "keep"
    ? rememberedFor(db, key, address, link, stands)
    : added;
}

function unopenedRow({ paste, opening: { state, address } }: Unopenable) {
  const { pasted: typedUrl, addedByToken } = paste;
  const leadsTo = parseLink(address).normalizedUrl;

  return { normalizedUrl: keyOf(paste), leadsTo, typedUrl, state, addedByToken };
}

export async function storeUnopened(
  { db }: Ports,
  links: ReadonlyArray<Unopenable>,
  trying: LinkClaim,
): Promise<ReadonlySet<string>> {
  if (links.length === 0) return new Set();

  const rows = links.map((link) => unopenedRow(link));
  const keys = rows.map(({ normalizedUrl }) => normalizedUrl);
  const replaced = links
    .flatMap(({ paste }) => replacedBy(paste))
    .filter((old) => !keys.includes(old));
  const row = storedUnopened(db, trying, rows);
  const stored = await commit(
    db,
    {
      rows: {
        before: [],
        writes: replaced.length === 0 ? [row] : [row, waitingLinksRemoved(db, replaced)],
        read: (resultOf) => resultOf(row),
      },
    },
    tryStands(trying, replaced.length === 0 ? [] : [...keys, ...replaced]),
  );

  return new Set(stored?.rows.map(({ normalizedUrl }) => normalizedUrl));
}

async function settledElsewhere(
  { db }: Ports,
  pasted: string,
  { address }: Opened | UnsavedOpening,
  { library }: LinkClaim,
): Promise<SaveResult> {
  const [held] = (await linksHeld(db, [pasted, address])).values();
  const saved = held === undefined ? null : await knownItem(db, held.normalizedUrl);

  if (saved !== null) return saved;

  if (await libraryChanged(db, library)) return CLOSED;

  const state = await waitingStateAt(db, parseLink(pasted).normalizedUrl);

  return state === null ? OVERTAKEN : { kind: "unsaved", state };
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
      const elsewhere = await settledElsewhere(ports, paste.pasted, opening, trying);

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

  return (
    (await saveExisting(ports, paste, opening, trying)) ??
    settledElsewhere(ports, paste.pasted, opening, trying)
  );
}

export async function saveItem(ports: Ports, paste: LinkPaste): Promise<SaveResult> {
  const { pasted } = paste;
  const refused = refusedHost(pasted);

  if (refused !== null) return refused;

  const { trying, held } = await linksBegun(ports.db, [pasted], replacedBy(paste));
  const link = held.get(keyOf(paste));
  const known = link === undefined ? null : await saveHeld(ports, paste, link);

  if (known !== null) return known;

  const openingOf = await openedLinks(ports, [pasted], ports.config.openingRequestLimit);

  return saveOpened(ports, paste, openingOf(pasted), trying);
}
