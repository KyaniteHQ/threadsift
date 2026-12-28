import { sql } from "drizzle-orm";

import { parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import { storedLink } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import type { ShortLinkResolution } from "../../fetch/core/short-link-resolve.ts";
import {
  holdsNoUnfetchedItem,
  itemPromoted,
  itemPromotedAndFetching,
} from "../../item/core/item-renamed.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import { alreadySaved, writeQueued } from "./item-queue.ts";
import type { Existing, Paste, Saved } from "./item-queue.ts";
import { aliasRaised, holdsNoRival, recordAlias } from "./short-link-aliases.ts";
import { holdsNoItem, saveUnresolved } from "./unresolved-save.ts";

export interface Resolved {
  readonly shortLink: string;
  readonly paste: Readonly<Paste>;
  readonly link: Readonly<Link>;
  readonly existing: Existing;
}

export interface ShortLinkPaste {
  readonly pasted: string;
  readonly digest: Paste["digest"];
  readonly existing: Existing;
  readonly addedByToken: Paste["addedByToken"];
}

async function promotedAndKept(
  ports: Ports,
  { shortLink, paste, link }: Readonly<Resolved>,
): Promise<Saved | null> {
  const { db } = ports;
  const promotion = itemPromotedAndFetching(db, shortLink, link, {
    address: paste.address,
    now: Date.now(),
  });
  const read = itemRead(db, { normalizedUrl: link.normalizedUrl });
  const promoted = await commit(
    db,
    {
      paste: sequence({
        opened: promotion,
        alias: written([
          aliasRaised(db, shortLink, link),
          recordAlias(db, shortLink, paste.address, link),
        ]),
        items: { before: [], writes: [read], read: (resultOf) => resultOf(read) },
      }),
    },
    holdsNoRival(db, shortLink, link),
  );

  if (promoted === null) return null;

  const { opened, items: found } = promoted.paste;

  await enqueueRows(ports, opened);

  return alreadySaved(found[0]);
}

export async function saveResolved(
  ports: Ports,
  resolved: Readonly<Resolved>,
): Promise<Saved | null> {
  const { db } = ports;
  const { shortLink, paste, link, existing } = resolved;
  const noRival = holdsNoRival(db, shortLink, link);
  const recorded = [recordAlias(db, shortLink, paste.address, link)];

  if (existing === "refresh") {
    return writeQueued(ports, paste, link, {
      guard: noRival,
      promoted: itemPromoted(db, shortLink, link),
      recorded,
    });
  }

  const added = await writeQueued(ports, paste, link, {
    guard: sql`${noRival} and ${holdsNoItem(db, link.normalizedUrl)} and ${holdsNoUnfetchedItem(db, shortLink)}`,
    recorded,
  });

  return added ?? promotedAndKept(ports, resolved);
}

export async function saveResolution(
  ports: Ports,
  { pasted, digest, existing, addedByToken }: Readonly<ShortLinkPaste>,
  resolution: Readonly<ShortLinkResolution>,
): Promise<Saved | null> {
  const shortLink = parseLink(pasted);

  return resolution.kind === "failed"
    ? saveUnresolved(ports, {
        paste: { address: pasted, addedByToken },
        link: shortLink,
        fetched: resolution.fetched,
        existing,
      })
    : saveResolved(ports, {
        shortLink: shortLink.normalizedUrl,
        paste: { originalUrl: pasted, address: resolution.address, digest, addedByToken },
        link: await storedLink(ports.db, resolution.address),
        existing,
      });
}
