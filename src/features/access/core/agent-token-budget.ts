import { and, eq, exists, gte, lt, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { BUDGET_SPENT } from "../../../core/contract/agent-token-contract.ts";
import type { BudgetSpent, TokenBudget } from "../../../core/contract/agent-token-contract.ts";
import { pageOf } from "../../../core/contract/link-spellings.ts";
import { isRefusedLink, needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { DAY_MS, startOfNextUtcDay, startOfUtcDay } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken, insertGuard, refusedWith } from "../../../core/kernel/guards.ts";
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

export function tokenItemsToday(
  db: Database,
  tokenIdOrColumn: number | typeof agentTokens.id,
  now: number,
) {
  const start = startOfUtcDay(now);

  return db.$count(
    items,
    and(
      eq(items.addedByToken, tokenIdOrColumn),
      gte(items.savedAt, start),
      lt(items.savedAt, start + DAY_MS),
    ),
  );
}

type Adding = Readonly<Pick<ItemRow, "addedByToken" | "savedAt">>;

const unlimitedOr = (limitHolds: SQL): SQL =>
  sql`(${agentTokens.dailyBudget} is null or ${limitHolds})`;

function tokenWithin(db: Database, tokenId: number, limitHolds: SQL) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(agentTokens)
      .where(and(eq(agentTokens.id, tokenId), unlimitedOr(limitHolds))),
  );
}

function dailyBudgetGuard(
  db: Database,
  { addedByToken, normalizedUrl, savedAt }: Readonly<Adding & { normalizedUrl: string }>,
) {
  if (addedByToken === null) return insertGuard(db, evenIfOvertaken(sql`1`), "budget");

  const held = exists(
    db
      .select({ one: sql`1` })
      .from(items)
      .where(eq(items.normalizedUrl, normalizedUrl)),
  );

  const roomLeft = sql`${tokenItemsToday(db, addedByToken, savedAt)} < ${agentTokens.dailyBudget}`;

  return insertGuard(db, sql`${held} or ${tokenWithin(db, addedByToken, roomLeft)}`, "budget");
}

export function tokensWithRoom(db: Database, now: number) {
  const roomLeft = sql`${tokenItemsToday(db, agentTokens.id, now)} < ${agentTokens.dailyBudget}`;

  return db.select({ id: agentTokens.id }).from(agentTokens).where(unlimitedOr(roomLeft));
}

export function addedWithinBudget<Insert extends BatchItem<"sqlite">>(
  db: Database,
  adding: Readonly<Adding & { normalizedUrl: string }>,
  insert: Insert,
) {
  return [dailyBudgetGuard(db, adding), insert] as const;
}

function budgetKeptGuard(db: Database, tokenId: number, now: number) {
  const notPassed = sql`${tokenItemsToday(db, tokenId, now)} <= ${agentTokens.dailyBudget}`;

  return insertGuard(db, tokenWithin(db, tokenId, notPassed), "budget");
}

export function groupWithinBudget<Result>(
  db: Database,
  { addedByToken, savedAt }: Readonly<Adding>,
  group: Change<Result>,
): Change<Result> {
  if (addedByToken === null) return group;

  return { ...group, writes: [...group.writes, budgetKeptGuard(db, addedByToken, savedAt)] };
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
  const counts = startedAhead(
    Promise.all([tokenItemsToday(db, caller.id, now), possiblyNew(db, urls)]),
  );
  const [token] = await db
    .select({ limit: agentTokens.dailyBudget })
    .from(agentTokens)
    .where(eq(agentTokens.id, caller.id));

  if (token === undefined) return UNKNOWN;

  if (token.limit !== null) {
    const [added, newItems] = await counts;

    if (newItems > 0 && added + newItems > token.limit) {
      return unlessHeld(db, spentUntilMidnight(now));
    }
  }

  return budgetAnswered(db, caller.id, run);
}
