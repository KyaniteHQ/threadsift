import { and, asc, eq, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { itemAddressFor } from "../contract/link-place.ts";
import { pageOf, spellingsOf } from "../contract/link-spellings.ts";
import {
  GITHUB_HOST,
  isInRepository,
  keyWithoutRoute,
  needsResolving,
  parseLink,
} from "../contract/links.ts";
import type { Link } from "../contract/links.ts";
import { storedAddressPaths } from "../contract/share-addresses.ts";
import { itemAliases, items } from "../schema/schema.ts";
import type { Database } from "./database.ts";
import { holdsNoRow } from "./guards.ts";
import { among } from "./sql-expressions.ts";

export type Naming = { readonly earlier: EarlierName | null } & (
  | { readonly kind: "alias"; readonly shortLink: string }
  | {
      readonly kind: "identity";
      readonly addresses: ReadonlyArray<string>;
      readonly otherSpellings: ReadonlyArray<string>;
    }
);

export interface StoredAddress {
  readonly normalizedUrl: string;
  readonly isOtherSpelling: boolean;
}

export interface HeldLink extends Link, StoredAddress {
  readonly address: string;
}

const held = alias(items, "held");

const REPOSITORIES = `https://${GITHUB_HOST}/`;
const AFTER_REPOSITORIES = `https://${GITHUB_HOST}0`;

function isOnGitHub(key: Readonly<SQLWrapper>): SQL {
  return sql`(${key} >= ${REPOSITORIES} and ${key} < ${AFTER_REPOSITORIES})`;
}

function namesInLowerCase(key: Readonly<SQLWrapper>): SQL {
  const path = sql`substr(${key}, ${REPOSITORIES.length + 1})`;
  const afterOwner = sql`substr(${path}, instr(${path}, '/') + 1)`;
  const namesEnd = sql`${REPOSITORIES.length} + instr(${path}, '/') + instr(${afterOwner}, '/')`;

  return sql`lower(substr(${key}, 1, ${namesEnd})) || substr(${key}, ${namesEnd} + 1)`;
}

const IS_ON_GITHUB = isOnGitHub(held.normalizedUrl);
const NAMES_IN_LOWER_CASE = namesInLowerCase(held.normalizedUrl);

interface AskedAddress {
  readonly normalizedUrl: string;
  readonly address: string;
}

interface EarlierName {
  readonly key: string;
  readonly originalUrl: string;
}

function earlierNameOf(address: string): EarlierName | null {
  const { normalizedUrl } = parseLink(address);
  const isShort = needsResolving(address);
  const key = isShort ? normalizedUrl : keyWithoutRoute(address);

  return isShort || key !== normalizedUrl
    ? { key, originalUrl: itemAddressFor(address, "owner") }
    : null;
}

function underEarlierName(names: ReadonlyArray<EarlierName>): SQL {
  const keys = names.map(({ key }) => key);
  const originals = names.map(({ originalUrl }) => originalUrl);

  return sql`(${among(items.normalizedUrl, keys)} and ${among(items.originalUrl, originals)})`;
}

function everySpelling(keys: ReadonlyArray<string>) {
  const spellings = [...new Set(keys.flatMap((key) => [key, ...spellingsOf(key)]))];

  return {
    spellings,
    pages: spellings.filter((key) => key.startsWith(REPOSITORIES) && isInRepository(key)),
  };
}

export function spellsOneOf(
  columns: ReadonlyArray<Readonly<SQLWrapper>>,
  keys: ReadonlyArray<string>,
): SQL {
  const { spellings, pages } = everySpelling(keys);
  const spelled = columns.flatMap((column) => [
    among(column, spellings),
    ...(pages.length === 0
      ? []
      : [sql`(${isOnGitHub(column)} and ${among(namesInLowerCase(column), pages)})`]),
  ]);

  return sql`(${or(...spelled)})`;
}

function underAnySpelling(keys: ReadonlyArray<string>): SQL {
  const { spellings, pages } = everySpelling(keys);
  const listed = among(items.normalizedUrl, spellings);

  if (pages.length === 0) return listed;

  const inAnyCase = sql`select ${held.id} from ${items} as ${held} where ${IS_ON_GITHUB} and ${among(NAMES_IN_LOWER_CASE, pages)}`;

  return sql`(${listed} or ${items.id} in (${inAnyCase}))`;
}

export function heldSpellings(keys: ReadonlyArray<string>): SQL {
  return sql`select case when ${IS_ON_GITHUB} then ${NAMES_IN_LOWER_CASE} else ${held.normalizedUrl} end from ${items} as ${held} where ${held.id} in (select ${items.id} from ${items} where ${underAnySpelling(keys)})`;
}

export function holdsNoSpelling(db: Database, keys: ReadonlyArray<string>): SQL {
  return holdsNoRow(db, items, underAnySpelling(keys));
}

export function holdsNoOtherItem(db: Database, { normalizedUrl, address }: AskedAddress): SQL {
  const exact = sql`exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl})`;
  const earlier = earlierNameOf(address);
  const others = [
    holdsNoSpelling(db, [normalizedUrl]),
    ...(earlier === null ? [] : [holdsNoRow(db, items, underEarlierName([earlier]))]),
  ];

  return sql`(${or(exact, and(...others))})`;
}

export function storedAddressesRead(db: Database, asked: ReadonlyArray<AskedAddress>) {
  const { statement, found } = matchingAddresses(db, asked);

  return {
    statement,
    found: (rows: StoredRows): ReadonlyMap<string, StoredAddress> =>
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
  asked: ReadonlyArray<AskedAddress>,
): Promise<ReadonlyMap<string, StoredAddress>> {
  const { statement, found } = storedAddressesRead(db, asked);

  return found(await statement);
}

type StoredRows = ReadonlyArray<{ readonly key: string; readonly originalUrl: string }>;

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

function matchingAddresses(db: Database, asked: ReadonlyArray<AskedAddress>) {
  const keys = asked.flatMap(({ normalizedUrl, address }) =>
    needsResolving(address) ? [] : [normalizedUrl],
  );
  const earlier = asked.flatMap(({ normalizedUrl, address }) => {
    const name = earlierNameOf(address);

    return name === null ? [] : [{ ...name, normalizedUrl }];
  });
  const wanted = Map.groupBy(new Set(keys), (key) => pageOf(key));
  const paths = [...new Set(keys.flatMap((key) => storedAddressPaths(key)))];
  const candidates = sql`select ${held.normalizedUrl} from json_each(${JSON.stringify(paths)}) as path
    cross join ${items} as ${held}
    where ${held.normalizedUrl} = path.value or
    (${held.normalizedUrl} >= path.value || '?' and ${held.normalizedUrl} < path.value || '@')`;
  const statement = db
    .select({ key: items.normalizedUrl, originalUrl: items.originalUrl })
    .from(items)
    .where(
      or(
        underAnySpelling(keys),
        paths.length === 0 ? undefined : sql`${items.normalizedUrl} in (${candidates})`,
        earlier.length === 0 ? undefined : underEarlierName(earlier),
      ),
    )
    .orderBy(asc(items.id));

  return {
    statement,
    found: (rows: StoredRows) => {
      const found = new Map<string, Matches>();
      const matched = (key: string): Matches => found.get(key) ?? NO_MATCHES;

      for (const { key, originalUrl } of rows) {
        for (const each of wanted.get(pageOf(parseLink(key).normalizedUrl)) ?? []) {
          found.set(each, matchedBy(each, key, matched(each)));
        }

        for (const name of earlier) {
          if (name.key !== key || name.originalUrl !== originalUrl) continue;

          const { own, others } = matched(name.normalizedUrl);

          found.set(name.normalizedUrl, { own: [...own, key], others });
        }
      }

      return found;
    },
  };
}

async function matchesOf(db: Database, asked: AskedAddress): Promise<Matches> {
  const { normalizedUrl } = asked;
  const { statement, found } = matchingAddresses(db, [asked]);

  return found(await statement).get(normalizedUrl) ?? NO_MATCHES;
}

const hasOldForms = ({ normalizedUrl }: Readonly<Link>): boolean =>
  storedAddressPaths(normalizedUrl).length > 0;

export async function storedLink(db: Database, address: string): Promise<Link> {
  const link = parseLink(address);

  if (!hasOldForms(link)) return link;

  const { own } = await matchesOf(db, { ...link, address });

  return { ...link, normalizedUrl: own[0] ?? link.normalizedUrl };
}

export async function namingOf(db: Database, absoluteUrl: string): Promise<Naming> {
  const link = parseLink(absoluteUrl);
  const { normalizedUrl } = link;

  const earlier = earlierNameOf(absoluteUrl);

  if (needsResolving(absoluteUrl)) return { kind: "alias", shortLink: normalizedUrl, earlier };

  const { own, others } =
    hasOldForms(link) || isInRepository(normalizedUrl)
      ? await matchesOf(db, { ...link, address: absoluteUrl })
      : { own: [], others: spellingsOf(normalizedUrl) };

  return {
    kind: "identity",
    earlier,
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

  return sql`(select ${held.id} from json_each(${all}) as address cross join ${items} as ${held} where ${held.normalizedUrl} = address.value order by min(address.key, ${addresses.length}), ${held.id} limit 1)`;
}

function itemIdOf(naming: Readonly<Naming>): SQL {
  if (naming.kind === "identity") return firstStored(naming.addresses, naming.otherSpellings);

  return sql`(select ${itemAliases.itemId} from ${itemAliases} where ${itemAliases.normalizedUrl} = ${naming.shortLink})`;
}

export function namedItem(naming: Readonly<Naming>): SQL {
  const { earlier } = naming;
  const itemId = itemIdOf(naming);

  if (earlier === null) return sql`${items.id} = ${itemId}`;

  const { key, originalUrl } = earlier;
  const first = sql`(select ${held.id} from ${items} as ${held} where ${held.normalizedUrl} = ${key} and ${held.originalUrl} = ${originalUrl})`;

  return sql`${items.id} = coalesce(${first}, ${itemId})`;
}
