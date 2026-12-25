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
  | { readonly kind: "identity"; readonly link: Link };

export interface AliasedItem extends Link {
  readonly id: number;
  readonly address: string;
}

const held = alias(items, "held");

export function storedAddresses(
  db: Database,
  links: ReadonlyArray<Link>,
): Promise<Map<string, string>> {
  const keys = links.map(({ normalizedUrl }) => normalizedUrl);
  const paths = [...new Set(links.flatMap((link) => storedAddressPaths(link)))];
  return matchingAddresses(db, keys, paths);
}

async function matchingAddresses(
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
  const rows = await db
    .select({ key: items.normalizedUrl })
    .from(items)
    .where(paths.length === 0 ? exact : sql`${exact} or ${items.normalizedUrl} in (${candidates})`)
    .orderBy(asc(items.id));
  const found = new Map<string, string>();
  for (const { key } of rows) {
    if (wanted.has(key)) {
      found.set(key, key);
      continue;
    }
    const identity = parseLink(key).normalizedUrl;
    if (wanted.has(identity) && !found.has(identity)) found.set(identity, key);
  }
  return found;
}

export async function storedLink(db: Database, address: string): Promise<Link> {
  const link = parseLink(address);
  const paths = storedAddressPaths(link);
  if (paths.length === 0) return link;

  const known = await matchingAddresses(db, [link.normalizedUrl], paths);

  return { ...link, normalizedUrl: known.get(link.normalizedUrl) ?? link.normalizedUrl };
}

export async function namingOf(db: Database, absoluteUrl: string): Promise<Naming> {
  return needsResolving(absoluteUrl)
    ? { kind: "alias", shortLink: parseLink(absoluteUrl).normalizedUrl }
    : { kind: "identity", link: await storedLink(db, absoluteUrl) };
}

export async function aliasedItem(
  db: Database,
  shortLink: string,
): Promise<AliasedItem | undefined> {
  const [found] = await db
    .select({
      id: items.id,
      normalizedUrl: items.normalizedUrl,
      kind: items.kind,
      source: items.source,
      address: itemAliases.address,
    })
    .from(itemAliases)
    .innerJoin(items, eq(items.id, itemAliases.itemId))
    .where(eq(itemAliases.normalizedUrl, shortLink));

  return found;
}

export function namedItem(naming: Readonly<Naming>): SQL {
  if (naming.kind === "identity") return eq(items.normalizedUrl, naming.link.normalizedUrl);

  const aliased = sql`(select ${itemAliases.itemId} from ${itemAliases} where ${itemAliases.normalizedUrl} = ${naming.shortLink})`;
  const holder = sql`(select ${held.id} from ${items} as ${held} where ${held.normalizedUrl} = ${naming.shortLink})`;

  return sql`${items.id} = coalesce(${aliased}, ${holder})`;
}
