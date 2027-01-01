import { and, eq, exists, gte, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { BUDGET_SPENT } from "../../../core/contract/agent-token-contract.ts";
import type { BudgetSpent, TokenBudget } from "../../../core/contract/agent-token-contract.ts";
import { pageOf } from "../../../core/contract/link-spellings.ts";
import { isRefusedLink, needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { DAY_MS, startOfNextUtcDay, startOfUtcDay } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { insertGuard, refusedWith } from "../../../core/kernel/guards.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import { storedAddresses } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { unlessHeld } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { agentTokens, itemAliases, items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import type { Caller } from "./caller.ts";

export function retryAfterSeconds({ until }: Readonly<BudgetSpent>, now: number): number {
  return Math.max(1, Math.ceil((until - now) / 1000));
}

export function budgetOf(limit: number | null, added: number): TokenBudget {
  if (limit === null) return { kind: "unlimited", added };

  return { kind: added < limit ? "within" : "spent", limit, added };
}

function spentUntilMidnight(now: number): BudgetSpent {
  return { kind: BUDGET_SPENT, until: startOfNextUtcDay(now) };
}

export interface UnknownToken {
  readonly kind: "unknown-token";
}

export type Budgeted<Result> = Result | BudgetSpent | UnknownToken;

const UNKNOWN: UnknownToken = { kind: "unknown-token" };

function itemsOfDay(db: Database, day: number) {
  return db.$count(
    items,
    and(
      eq(items.addedByToken, agentTokens.id),
      gte(items.savedAt, day),
      lt(items.savedAt, day + DAY_MS),
    ),
  );
}

export function addedToday(db: Database, now: number): SQL<number> {
  const day = startOfUtcDay(now);

  return sql<number>`case when ${agentTokens.addedDay} = ${day} then ${agentTokens.addedCount} else ${itemsOfDay(db, day)} end`;
}

type Adding = Readonly<Pick<ItemRow, "addedByToken" | "savedAt">> & {
  readonly normalizedUrls: ReadonlyArray<string>;
};

const unlimitedOr = (limitHolds: SQL): SQL =>
  sql`(${agentTokens.dailyBudget} is null or ${limitHolds})`;

export function tokensWithRoom(db: Database, now: number) {
  const roomLeft = sql`${addedToday(db, now)} < ${agentTokens.dailyBudget}`;

  return db.select({ id: agentTokens.id }).from(agentTokens).where(unlimitedOr(roomLeft));
}

function tokenWithin(db: Database, tokenId: number, limitHolds: SQL) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(agentTokens)
      .where(and(eq(agentTokens.id, tokenId), unlimitedOr(limitHolds))),
  );
}

function newAmong(normalizedUrls: ReadonlyArray<string>): SQL {
  const sent = JSON.stringify([...new Set(normalizedUrls)]);

  return sql`(select count(*) from json_each(${sent}) as sent where not exists (select 1 from ${items} where ${items.normalizedUrl} = sent.value))`;
}

function addedCounted(db: Database, tokenId: number, { savedAt, normalizedUrls }: Adding) {
  const day = startOfUtcDay(savedAt);
  const added = newAmong(normalizedUrls);

  return db
    .update(agentTokens)
    .set({ addedDay: day, addedCount: sql`${addedToday(db, savedAt)} + ${added}` })
    .where(
      and(
        eq(agentTokens.id, tokenId),
        or(isNull(agentTokens.addedDay), lte(agentTokens.addedDay, day)),
        sql`${added} > 0`,
      ),
    );
}

type Statements = ReadonlyArray<BatchItem<"sqlite">>;

export function addedWithinBudget(
  db: Database,
  adding: Adding,
  insert: BatchItem<"sqlite">,
): Statements {
  const { addedByToken, savedAt, normalizedUrls } = adding;

  if (addedByToken === null) return [insert];

  const added = newAmong(normalizedUrls);
  const roomLeft = sql`${addedToday(db, savedAt)} + ${added} <= ${agentTokens.dailyBudget}`;

  return [
    insertGuard(db, sql`${added} = 0 or ${tokenWithin(db, addedByToken, roomLeft)}`, "budget"),
    addedCounted(db, addedByToken, adding),
    insert,
  ];
}

export function groupWithinBudget<Result>(
  db: Database,
  adding: Adding,
  group: Change<Result>,
): Change<Result> {
  const { addedByToken, savedAt } = adding;

  if (addedByToken === null) return group;

  const notPassed = sql`${addedToday(db, savedAt)} <= ${agentTokens.dailyBudget}`;

  return {
    ...group,
    writes: [
      addedCounted(db, addedByToken, adding),
      ...group.writes,
      insertGuard(db, tokenWithin(db, addedByToken, notPassed), "budget"),
    ],
  };
}

async function refusedBudget(
  db: Database,
  tokenId: number | null,
): Promise<BudgetSpent | UnknownToken> {
  const [token] = await db
    .select({ id: agentTokens.id })
    .from(agentTokens)
    .where(sql`${agentTokens.id} = ${tokenId}`);

  return token === undefined ? UNKNOWN : spentUntilMidnight(Date.now());
}

export async function budgetAnswered<Saved>(
  db: Database,
  tokenId: number | null,
  run: () => Promise<Saved>,
): Promise<Budgeted<Saved>> {
  try {
    return await run();
  } catch (error) {
    if (!refusedWith(error, "budget")) throw error;
  }

  return refusedBudget(db, tokenId);
}

async function possiblyNew(db: Database, urls: ReadonlyArray<string>): Promise<number> {
  const links = new Map<string, Link & { readonly address: string }>();

  for (const url of urls) {
    if (isRefusedLink(url)) continue;
    const link = parseLink(url);
    const { normalizedUrl } = link;
    links.set(needsResolving(url) ? normalizedUrl : pageOf(normalizedUrl), {
      ...link,
      address: url,
    });
  }

  if (links.size === 0) return 0;

  const listed = [...links.values()].map(({ normalizedUrl }) => normalizedUrl);

  const [stored, aliases] = await Promise.all([
    storedAddresses(db, [...links.values()]),
    db
      .select({ key: itemAliases.normalizedUrl })
      .from(itemAliases)
      .where(among(itemAliases.normalizedUrl, listed)),
  ]);

  const known = new Set([...stored.keys(), ...aliases.map(({ key }) => key)]);

  return links.size - known.size;
}

export async function withinBudget<Saved>(
  { db }: Readonly<Pick<Ports, "db">>,
  caller: Readonly<Caller>,
  urls: ReadonlyArray<string>,
  run: () => Promise<Saved>,
): Promise<Budgeted<Saved> | Closed> {
  if (caller.kind === "owner") return run();

  const now = Date.now();
  const counted = startedAhead(possiblyNew(db, urls));
  const [token] = await db
    .select({ limit: agentTokens.dailyBudget, added: addedToday(db, now) })
    .from(agentTokens)
    .where(eq(agentTokens.id, caller.id));

  if (token === undefined) return UNKNOWN;

  if (token.limit !== null) {
    const newItems = await counted;

    if (newItems > 0 && token.added + newItems > token.limit) {
      return unlessHeld(db, spentUntilMidnight(now));
    }
  }

  return budgetAnswered(db, caller.id, run);
}
