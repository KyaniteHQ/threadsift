import { asc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { needsResolving, parseLink } from "../contract/links.ts";
import type { Link } from "../contract/links.ts";
import { storedAddressPaths } from "../contract/share-addresses.ts";
import { itemAliases, items } from "../schema/schema.ts";
import type { Database } from "./database.ts";
import { among } from "./sql-expressions.ts";

export type Naming =
  | { readonly kind: "alias"; readonly shortLink: string }
  | { readonly kind: "identity"; readonly link: Link; readonly addresses: ReadonlyArray<string> };

export interface HeldLink extends Link {
  readonly address: string;
}

const held = alias(items, "held");

export function storedAddressesRead(db: Database, links: ReadonlyArray<Link>) {
  const keys = links.map(({ normalizedUrl }) => normalizedUrl);
  const paths = [...new Set(keys.flatMap((key) => storedAddressPaths(key)))];
  const { statement, found } = matchingAddresses(db, keys, paths);

  return {
    statement,
    found: (rows: StoredKeys): ReadonlyMap<string, string> =>
      new Map(
        [...found(rows)].flatMap(([key, [best]]) => (best === undefined ? [] : [[key, best]])),
      ),
  };
}

export async function storedAddresses(
  db: Database,
  links: ReadonlyArray<Link>,
): Promise<ReadonlyMap<string, string>> {
  const { statement, found } = storedAddressesRead(db, links);

  return found(await statement);
}

type StoredKeys = ReadonlyArray<{ readonly key: string }>;

function matchingAddresses(
  db: Database,
  keys: ReadonlyArray<string>,
  paths: ReadonlyArray<string>,
) {
  const wanted = new Set(keys);
  const exact = among(items.normalizedUrl, keys);
  const candidates = sql`select ${held.normalizedUrl} from json_each(${JSON.stringify(paths)}) as path
    cross join ${items} as ${held}
    where ${held.normalizedUrl} = path.value or
    (${held.normalizedUrl} >= path.value || '?' and ${held.normalizedUrl} < path.value || '@')`;
  const statement = db
    .select({ key: items.normalizedUrl })
    .from(items)
    .where(paths.length === 0 ? exact : sql`${exact} or ${items.normalizedUrl} in (${candidates})`)
    .orderBy(asc(items.id));

  return {
    statement,
    found: (rows: StoredKeys) => {
      const found = new Map<string, ReadonlyArray<string>>();

      for (const { key } of rows) {
        if (wanted.has(key)) {
          found.set(key, [key, ...(found.get(key) ?? [])]);
          continue;
        }

        const identity = parseLink(key).normalizedUrl;

        if (wanted.has(identity)) found.set(identity, [...(found.get(identity) ?? []), key]);
      }

      return found;
    },
  };
}

async function addressesOf(db: Database, link: Readonly<Link>): Promise<ReadonlyArray<string>> {
  const paths = storedAddressPaths(link.normalizedUrl);
  if (paths.length === 0) return [];

  const { statement, found } = matchingAddresses(db, [link.normalizedUrl], paths);

  return found(await statement).get(link.normalizedUrl) ?? [];
}

export async function storedLink(db: Database, address: string): Promise<Link> {
  const link = parseLink(address);
  const [best = link.normalizedUrl] = await addressesOf(db, link);

  return { ...link, normalizedUrl: best };
}

export async function namingOf(db: Database, absoluteUrl: string): Promise<Naming> {
  const link = parseLink(absoluteUrl);

  if (needsResolving(absoluteUrl)) return { kind: "alias", shortLink: link.normalizedUrl };

  const stored = await addressesOf(db, link);
  const [best = link.normalizedUrl] = stored;

  return {
    kind: "identity",
    link: { ...link, normalizedUrl: best },
    addresses: [...new Set([link.normalizedUrl, ...stored])],
  };
}

export function aliasedItemsRead(db: Database, shortLinks: ReadonlyArray<string>) {
  return db
    .select({
      shortLink: sql<string>`${itemAliases.normalizedUrl}`.as("short_link"),
      normalizedUrl: items.normalizedUrl,
      kind: items.kind,
      source: items.source,
      address: itemAliases.address,
    })
    .from(itemAliases)
    .innerJoin(items, eq(items.id, itemAliases.itemId))
    .where(among(itemAliases.normalizedUrl, shortLinks));
}

function firstStored(addresses: ReadonlyArray<string>): SQL {
  return sql`${items.id} = (select ${held.id} from json_each(${JSON.stringify(addresses)}) as address cross join ${items} as ${held} where ${held.normalizedUrl} = address.value order by address.key limit 1)`;
}

export function namedItem(naming: Readonly<Naming>): SQL {
  if (naming.kind === "identity") return firstStored(naming.addresses);

  return sql`${items.id} = (select ${itemAliases.itemId} from ${itemAliases} where ${itemAliases.normalizedUrl} = ${naming.shortLink})`;
}
