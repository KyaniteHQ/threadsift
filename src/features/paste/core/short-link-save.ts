import { eq, sql } from "drizzle-orm";

import { parseLink, redditRefOf } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import { storedLink } from "../../../core/kernel/link-naming.ts";
import type { AliasedItem } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import { heldBatch } from "../../../core/library-hold/restore-hold.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ShortLinkResolution } from "../../fetch/core/short-link-resolve.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import { writeQueued } from "./item-queue.ts";
import type { Existing, Paste, Saved } from "./item-queue.ts";
import {
  aliasRaised,
  holdsAlias,
  holdsNoRival,
  holdsNoUnresolvedItem,
  itemAddress,
  promotionClosingJobs,
  promotionMovingFirstRead,
  recordAlias,
} from "./short-link-aliases.ts";
import { holdsNoItem } from "./unresolved-save.ts";
import { saveUnresolved } from "./unresolved-save.ts";

export interface Resolved {
  readonly shortLink: string;
  readonly paste: Readonly<Paste>;
  readonly link: Readonly<Link>;
  readonly existing: Existing;
  readonly stale: Readonly<AliasedItem> | undefined;
}

interface Kept {
  readonly shortLink: string;
  readonly paste: Readonly<Paste>;
  readonly existing: Existing;
  readonly stale: Readonly<AliasedItem>;
}

export interface ShortLinkPaste {
  readonly pasted: string;
  readonly digest: Paste["digest"];
  readonly existing: Existing;
  readonly addedByToken: Paste["addedByToken"];
}

async function promotedAndKept(ports: Ports, resolved: Readonly<Resolved>): Promise<Saved | null> {
  const { paste, link } = resolved;
  const { db } = ports;
  const noRival = holdsNoRival(db, resolved, link);
  const promotion = promotionMovingFirstRead(db, resolved, link, {
    address: paste.address,
    now: Date.now(),
  });
  const read = itemRead(db, eq(items.normalizedUrl, link.normalizedUrl));
  const promoted = await commit(
    db,
    {
      paste: sequence({
        opened: promotion,
        alias: written([
          aliasRaised(db, resolved, paste.address, link),
          recordAlias(db, resolved, paste.address, link),
        ]),
        items: { before: [], writes: [read], read: (resultOf) => resultOf(read) },
      }),
    },
    noRival,
  );

  if (promoted === null) return null;

  const { opened, items: found } = promoted.paste;

  await enqueueRows(ports, opened);

  const [item] = found;

  return item === undefined ? null : { kind: "saved", item, created: false };
}

function promotedOnRefresh(ports: Ports, resolved: Readonly<Resolved>): Promise<Saved | null> {
  const { paste, link } = resolved;
  const { db } = ports;

  return writeQueued(ports, paste, link, {
    guard: holdsNoRival(db, resolved, link),
    promoted: promotionClosingJobs(db, resolved, link),
    recorded: [recordAlias(db, resolved, paste.address, link)],
  });
}

export async function saveResolved(
  ports: Ports,
  resolved: Readonly<Resolved>,
): Promise<Saved | null> {
  if (resolved.existing === "refresh") return promotedOnRefresh(ports, resolved);

  const { db } = ports;
  const { paste, link } = resolved;
  const noRival = holdsNoRival(db, resolved, link);

  const added = await writeQueued(ports, paste, link, {
    guard: sql`${noRival} and ${holdsNoItem(db, link.normalizedUrl)} and ${holdsNoUnresolvedItem(db, resolved)}`,
    recorded: [recordAlias(db, resolved, paste.address, link)],
  });

  return added ?? promotedAndKept(ports, resolved);
}

async function saveKept(
  ports: Ports,
  { shortLink, paste, existing, stale }: Readonly<Kept>,
): Promise<Saved | null> {
  const { db } = ports;
  const holds = holdsAlias(db, shortLink, stale);

  if (existing === "refresh") {
    return writeQueued(ports, paste, stale, { guard: holds });
  }

  const kept = await heldBatch(db, [itemRead(db, eq(items.id, stale.id))] as const, holds);

  const [[item] = []] = kept ?? [];

  return item === undefined ? null : { kind: "saved", item, created: false };
}

export async function saveResolution(
  ports: Ports,
  { pasted, digest, existing, addedByToken }: Readonly<ShortLinkPaste>,
  resolution: Readonly<ShortLinkResolution>,
  stale: Readonly<AliasedItem> | undefined,
): Promise<Saved | null> {
  const shortLink = parseLink(pasted);

  if (
    stale !== undefined &&
    (resolution.kind === "failed" || redditRefOf(resolution.address) === null)
  ) {
    return saveKept(ports, {
      shortLink: shortLink.normalizedUrl,
      paste: { originalUrl: pasted, address: itemAddress(stale), digest, addedByToken },
      existing,
      stale,
    });
  }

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
        stale,
      });
}
