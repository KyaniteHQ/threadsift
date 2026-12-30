import { needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { aliasedItemsRead, storedAddressesRead } from "../../../core/kernel/link-naming.ts";
import type { HeldLink } from "../../../core/kernel/link-naming.ts";
import { commit } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { tryBegun } from "../../../core/waiting-links/waiting-rows.ts";

export type HeldLinks = ReadonlyMap<string, HeldLink>;

const NONE = new Map<string, never>();

function heldRead(db: Database, addresses: ReadonlyArray<string>): Change<HeldLinks> {
  const links = addresses.map((address) => ({ ...parseLink(address), address }));
  const short = links.filter(({ address }) => needsResolving(address));
  const whole = links.filter(({ address }) => !needsResolving(address));
  const aliased = aliasedItemsRead(
    db,
    short.map(({ normalizedUrl }) => normalizedUrl),
  );
  const stored = storedAddressesRead(db, whole);

  return {
    before: [],
    writes: [
      ...(short.length === 0 ? [] : [aliased]),
      ...(whole.length === 0 ? [] : [stored.statement]),
    ],
    read: (resultOf) => {
      const best = whole.length === 0 ? NONE : stored.found(resultOf(stored.statement));
      const items = short.length === 0 ? [] : resultOf(aliased);

      return new Map([
        ...items.map(({ shortLink, ...item }) => [shortLink, item] as const),
        ...whole.flatMap((link) => {
          const normalizedUrl = best.get(link.normalizedUrl);

          return normalizedUrl === undefined
            ? []
            : [[link.normalizedUrl, { ...link, normalizedUrl }] as const];
        }),
      ]);
    },
  };
}

export async function linksHeld(
  db: Database,
  addresses: ReadonlyArray<string>,
): Promise<HeldLinks> {
  return (await commit(db, { held: heldRead(db, addresses) }))?.held ?? NONE;
}

export async function linksBegun(
  db: Database,
  addresses: ReadonlyArray<string>,
  replaced: ReadonlyArray<string> = [],
) {
  const keys = addresses.map((address) => parseLink(address).normalizedUrl);
  const begun = await commit(db, {
    trying: tryBegun(db, [...new Set([...keys, ...replaced])]),
    held: heldRead(db, addresses),
  });

  if (begun === null) throw new Error("an unconditional batch was refused");

  return begun;
}
