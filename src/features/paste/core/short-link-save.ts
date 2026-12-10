import { eq, sql } from "drizzle-orm";

import { parseLink, redditRefOf } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { storedLink } from "../../../core/kernel/link-naming.ts";
import type { AliasedItem } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { heldBatch } from "../../../core/kernel/restore-hold.ts";
import { items } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import type { ShortLinkResolution } from "../../fetch/core/fetch-link.ts";
import { writeQueued } from "../../item/core/item-rows.ts";
import type { Existing, Paste, Saved } from "../../item/core/item-rows.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import {
  holdsAlias,
  holdsNoFailedItem,
  holdsNoRival,
  itemAddress,
  promotableFailedItem,
  promotionClosingJobs,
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

const PROMOTED_ITEM = 6;

const KEPT_ITEM = 0;

async function promotedAndKept(ports: Ports, resolved: Readonly<Resolved>): Promise<Saved | null> {
  const { paste, link } = resolved;
  const { db } = ports;
  const noRival = holdsNoRival(db, resolved, link);

  const promotable = promotableFailedItem(db, resolved, link.normalizedUrl);
  const changed = sql`(${items.source}, ${items.kind}) is not (${link.source}, ${link.kind})`;
  const promoted = await heldBatch(
    db,
    [
      ...STALE.itemChanged(db, sql`${promotable} and ${changed}`),
      ...promotionClosingJobs(db, resolved, link),
      recordAlias(db, resolved, paste.address, link),
      itemRead(db, eq(items.normalizedUrl, link.normalizedUrl)),
    ] as const,
    noRival,
  );

  const item = promoted?.[PROMOTED_ITEM][0];

  return item === undefined ? null : { kind: "saved", item, created: false };
}

function promotedOnRefresh(ports: Ports, resolved: Readonly<Resolved>): Promise<Saved | null> {
  const { paste, link } = resolved;
  const { db } = ports;

  return writeQueued(ports, paste, link, {
    guard: holdsNoRival(db, resolved, link),
    before: promotionClosingJobs(db, resolved, link),
    after: [recordAlias(db, resolved, paste.address, link)],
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
    guard: sql`${noRival} and ${holdsNoItem(db, link.normalizedUrl)} and ${holdsNoFailedItem(db, resolved)}`,
    after: [recordAlias(db, resolved, paste.address, link)],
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
    return writeQueued(ports, paste, stale, { guard: holds, after: [] });
  }

  const kept = await heldBatch(db, [itemRead(db, eq(items.id, stale.id))] as const, holds);

  const item = kept?.[KEPT_ITEM][0];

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
