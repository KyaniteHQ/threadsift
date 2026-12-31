import { asc, eq, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { pageOf, spellingsOf } from "../contract/link-spellings.ts";
import { isInRepository, needsResolving, parseLink } from "../contract/links.ts";
import type { Link } from "../contract/links.ts";
import { storedAddressPaths } from "../contract/share-addresses.ts";
import { itemAliases, items } from "../schema/schema.ts";
import type { Database } from "./database.ts";
import { holdsNoRow } from "./guards.ts";
import { among } from "./sql-expressions.ts";

export type Naming =
  | { readonly kind: "alias"; readonly shortLink: string }
  | {
      readonly kind: "identity";
      readonly addresses: ReadonlyArray<string>;
      readonly otherSpellings: ReadonlyArray<string>;
    };

export interface StoredAddress {
  readonly normalizedUrl: string;
  readonly isOtherSpelling: boolean;
}

export interface HeldLink extends Link, StoredAddress {
  readonly address: string;
}

const held = alias(items, "held");

const REPOSITORIES = "https://github.com/";
const AFTER_REPOSITORIES = "https://github.com0";

function repositoryPages(keys: ReadonlyArray<string>) {
  return keys.flatMap((key) => {
    const page = pageOf(key);

    if (!isInRepository(page) || !page.startsWith(REPOSITORIES)) return [];

    const nameEnd = page.indexOf("/", page.indexOf("/", REPOSITORIES.length) + 1);
    const names = page.slice(0, nameEnd);

    return spellingsOf(key).flatMap((spelling) =>
      spelling.startsWith(names) ? [[nameEnd, spelling] as const] : [],
    );
  });
}

function underAnySpelling(keys: ReadonlyArray<string>): SQL {
  const spellings = [...new Set(keys.flatMap((key) => [key, ...spellingsOf(key)]))];
  const listed = among(items.normalizedUrl, spellings);
  const pages = repositoryPages(keys);

  if (pages.length === 0) return listed;

  const nameEnd = sql`json_extract(page.value, '$[0]')`;
  const inAnyCase = sql`select ${held.id} from json_each(${JSON.stringify(pages)}) as page
    cross join ${items} as ${held}
    where ${held.normalizedUrl} >= ${REPOSITORIES} and ${held.normalizedUrl} < ${AFTER_REPOSITORIES}
    and lower(substr(${held.normalizedUrl}, 1, ${nameEnd})) || substr(${held.normalizedUrl}, ${nameEnd} + 1) = json_extract(page.value, '$[1]')`;

  return sql`(${listed} or ${items.id} in (${inAnyCase}))`;
}

export function holdsNoSpelling(db: Database, keys: ReadonlyArray<string>): SQL {
  return holdsNoRow(db, items, underAnySpelling(keys));
}

export function holdsNoOtherSpelling(db: Database, key: string): SQL {
  const exact = sql`exists (select 1 from ${items} where ${items.normalizedUrl} = ${key})`;

  return sql`(${or(exact, holdsNoSpelling(db, [key]))})`;
}

export function storedAddressesRead(db: Database, links: ReadonlyArray<Link>) {
  const keys = links.map(({ normalizedUrl }) => normalizedUrl);
  const { statement, found } = matchingAddresses(db, keys);

  return {
    statement,
    found: (rows: StoredKeys): ReadonlyMap<string, StoredAddress> =>
      new Map(
        [...found(rows)].flatMap(([key, { own, others }]) => {
          const [normalizedUrl] = [...own, ...others];

          return normalizedUrl === undefined
            ? []
            : [[key, { normalizedUrl, isOtherSpelling: own.length === 0 }] as const];
        }),
      ),
  };
}

export async function storedAddresses(
  db: Database,
  links: ReadonlyArray<Link>,
): Promise<ReadonlyMap<string, StoredAddress>> {
  const { statement, found } = storedAddressesRead(db, links);

  return found(await statement);
}

type StoredKeys = ReadonlyArray<{ readonly key: string }>;

interface Matches {
  readonly own: ReadonlyArray<string>;
  readonly others: ReadonlyArray<string>;
}

const NO_MATCHES: Matches = { own: [], others: [] };

function matchedBy(wanted: string, key: string, { own, others }: Matches): Matches {
  if (key === wanted) return { own: [key, ...own], others };

  return parseLink(key).normalizedUrl === wanted
    ? { own: [...own, key], others }
    : { own, others: [...others, key] };
}

function matchingAddresses(db: Database, keys: ReadonlyArray<string>) {
  const wanted = Map.groupBy(new Set(keys), (key) => pageOf(key));
  const paths = [...new Set(keys.flatMap((key) => storedAddressPaths(key)))];
  const spelled = underAnySpelling(keys);
  const candidates = sql`select ${held.normalizedUrl} from json_each(${JSON.stringify(paths)}) as path
    cross join ${items} as ${held}
    where ${held.normalizedUrl} = path.value or
    (${held.normalizedUrl} >= path.value || '?' and ${held.normalizedUrl} < path.value || '@')`;
  const statement = db
    .select({ key: items.normalizedUrl })
    .from(items)
    .where(
      paths.length === 0 ? spelled : sql`${spelled} or ${items.normalizedUrl} in (${candidates})`,
    )
    .orderBy(asc(items.id));

  return {
    statement,
    found: (rows: StoredKeys) => {
      const found = new Map<string, Matches>();

      for (const { key } of rows) {
        for (const each of wanted.get(pageOf(parseLink(key).normalizedUrl)) ?? []) {
          found.set(each, matchedBy(each, key, found.get(each) ?? NO_MATCHES));
        }
      }

      return found;
    },
  };
}

async function matchesOf(db: Database, { normalizedUrl }: Readonly<Link>): Promise<Matches> {
  const { statement, found } = matchingAddresses(db, [normalizedUrl]);

  return found(await statement).get(normalizedUrl) ?? NO_MATCHES;
}

const hasOldForms = ({ normalizedUrl }: Readonly<Link>): boolean =>
  storedAddressPaths(normalizedUrl).length > 0;

export async function storedLink(db: Database, address: string): Promise<Link> {
  const link = parseLink(address);

  if (!hasOldForms(link)) return link;

  const { own } = await matchesOf(db, link);

  return { ...link, normalizedUrl: own[0] ?? link.normalizedUrl };
}

export async function namingOf(db: Database, absoluteUrl: string): Promise<Naming> {
  const link = parseLink(absoluteUrl);
  const { normalizedUrl } = link;

  if (needsResolving(absoluteUrl)) return { kind: "alias", shortLink: normalizedUrl };

  const { own, others } =
    hasOldForms(link) || isInRepository(normalizedUrl)
      ? await matchesOf(db, link)
      : { own: [], others: spellingsOf(normalizedUrl) };

  return {
    kind: "identity",
    addresses: [...new Set([normalizedUrl, ...own])],
    otherSpellings: others.filter((other) => other !== normalizedUrl),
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

function firstStored(addresses: ReadonlyArray<string>, otherSpellings: ReadonlyArray<string>): SQL {
  const all = JSON.stringify([...addresses, ...otherSpellings]);

  return sql`${items.id} = (select ${held.id} from json_each(${all}) as address cross join ${items} as ${held} where ${held.normalizedUrl} = address.value order by min(address.key, ${addresses.length}), ${held.id} limit 1)`;
}

export function namedItem(naming: Readonly<Naming>): SQL {
  if (naming.kind === "identity") {
    return firstStored(naming.addresses, naming.otherSpellings);
  }

  return sql`${items.id} = (select ${itemAliases.itemId} from ${itemAliases} where ${itemAliases.normalizedUrl} = ${naming.shortLink})`;
}
