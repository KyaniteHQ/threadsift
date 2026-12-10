import { and, desc, eq, sql, isNull, lte, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  ScopeListSchema,
  type Scope,
  type TokenBudget,
  DEFAULT_TOKEN_BUDGET,
} from "../../../core/contract/agent-token-contract.ts";
import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { guardedWrite } from "../../../core/kernel/guards.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { type AgentTokenRow, agentTokens } from "../../../core/kernel/schema.ts";
import { budgetOf, tokenItemsToday } from "./agent-token-budget.ts";
import { sessionIsLive } from "./sessions.ts";

const TOKEN_BYTES = 32;
const TOKEN_PREFIX = "tsa_";
const LAST_USE_STEP_MS = 3_600_000;

type TokenSummary = Omit<AgentTokenRow, "digest" | "scopes" | "dailyBudget"> & {
  readonly scopes: readonly Scope[];
  readonly budget: TokenBudget;
};

const summary = {
  id: agentTokens.id,
  name: agentTokens.name,
  createdAt: agentTokens.createdAt,
  lastUsedAt: agentTokens.lastUsedAt,
  scopes: agentTokens.scopes,
  dailyBudget: agentTokens.dailyBudget,
};

type SummaryRow = Omit<AgentTokenRow, "digest"> & { readonly added: number };

function scopesOf(tokenId: number, stored: AgentTokenRow["scopes"]): readonly Scope[] {
  const scopes = parsedJson(ScopeListSchema, stored);

  if (scopes !== null) return scopes;

  report("token-scopes-unreadable", { tokenId });

  return [];
}

function summaryOf(
  { dailyBudget, added, ...row }: Readonly<SummaryRow>,
  now: number,
): TokenSummary {
  return {
    ...row,
    scopes: scopesOf(row.id, row.scopes),
    budget: budgetOf(dailyBudget, added, now),
  };
}

function summaries(ports: Ports, now: number) {
  return ports.db
    .select({ ...summary, added: tokenItemsToday(ports.db, agentTokens.id, now) })
    .from(agentTokens);
}

type CreatedToken = { readonly token: TokenSummary; readonly value: string } | null;

async function storedToken(
  ports: Ports,
  sessionId: string,
  {
    name,
    scopes,
    dailyBudget,
  }: Readonly<{ name: string; scopes: readonly Scope[]; dailyBudget: number | null }>,
  alongside: (digest: string) => readonly BatchItem<"sqlite">[],
): Promise<CreatedToken> {
  const value = `${TOKEN_PREFIX}${randomSecret(ports.crypto, TOKEN_BYTES)}`;

  const digest = digestOf(ports.crypto, value);

  const insert = ports.db
    .insert(agentTokens)
    .values({
      name,
      digest,
      createdAt: Date.now(),
      scopes: JSON.stringify([...new Set(scopes)]),
      dailyBudget,
    })
    .returning(summary);

  const stored = await guardedWrite(
    ports.db,
    sessionIsLive(ports.crypto, sessionId),
    insert,
    alongside(digest),
  );
  if (stored === null) return null;
  const [token] = stored;

  if (token === undefined) {
    throw new Error("The agent token was not stored");
  }

  return { token: summaryOf({ ...token, added: 0 }, Date.now()), value };
}

export function createToken(
  ports: Ports,
  sessionId: string,
  name: string,
  scopes: readonly Scope[],
  dailyBudget: number | null = DEFAULT_TOKEN_BUDGET,
): Promise<CreatedToken> {
  return storedToken(ports, sessionId, { name, scopes, dailyBudget }, () => []);
}

export function createTokenAlongside(
  ports: Ports,
  sessionId: string,
  name: string,
  scopes: readonly Scope[],
  alongside: (digest: string) => readonly BatchItem<"sqlite">[],
): Promise<CreatedToken> {
  return storedToken(
    ports,
    sessionId,
    { name, scopes, dailyBudget: DEFAULT_TOKEN_BUDGET },
    alongside,
  );
}

export async function listTokens(ports: Ports): Promise<TokenSummary[]> {
  const now = Date.now();

  const rows = await summaries(ports, now).orderBy(
    desc(agentTokens.createdAt),
    desc(agentTokens.id),
  );

  return rows.map((row) => summaryOf(row, now));
}

export async function changeBudget(
  ports: Ports,
  id: number,
  dailyBudget: number | null,
): Promise<TokenSummary | undefined> {
  const now = Date.now();

  const changed = await ports.db
    .update(agentTokens)
    .set({ dailyBudget })
    .where(eq(agentTokens.id, id))
    .returning({ id: agentTokens.id });

  if (changed.length === 0) return undefined;

  const [row] = await summaries(ports, now).where(eq(agentTokens.id, id));

  return row === undefined ? undefined : summaryOf(row, now);
}

export function revokeAllTokens(db: Database) {
  return db.delete(agentTokens);
}

export async function revokeConfirmedTokens(
  db: Database,
  ids: readonly number[],
): Promise<boolean> {
  const expected = JSON.stringify([...new Set(ids)].toSorted((a, b) => a - b));
  const stored = sql`(select json_group_array(id) from (select id from ${agentTokens} order by id))`;
  const revoked = await revokeAllTokens(db)
    .where(sql`${stored} = ${expected}`)
    .returning({ id: agentTokens.id });
  return revoked.length > 0;
}

export async function revokeToken(ports: Ports, id: number): Promise<boolean> {
  const revoked = await ports.db
    .delete(agentTokens)
    .where(eq(agentTokens.id, id))
    .returning({ id: agentTokens.id });

  return revoked.length > 0;
}

export interface VerifiedToken {
  readonly id: number;
  readonly name: string;
  readonly scopes: readonly Scope[];
}

export async function verifyToken(ports: Ports, value: string): Promise<VerifiedToken | undefined> {
  const now = Date.now();
  const staleBefore = now - LAST_USE_STEP_MS;

  const [row] = await ports.db
    .select({
      id: agentTokens.id,
      name: agentTokens.name,
      scopes: agentTokens.scopes,
      lastUsedAt: agentTokens.lastUsedAt,
    })
    .from(agentTokens)
    .where(eq(agentTokens.digest, digestOf(ports.crypto, value)));

  if (row === undefined) {
    return undefined;
  }

  if (row.lastUsedAt === null || row.lastUsedAt <= staleBefore) {
    await ports.db
      .update(agentTokens)
      .set({ lastUsedAt: now })
      .where(
        and(
          eq(agentTokens.id, row.id),
          or(isNull(agentTokens.lastUsedAt), lte(agentTokens.lastUsedAt, staleBefore)),
        ),
      );
  }

  return { id: row.id, name: row.name, scopes: scopesOf(row.id, row.scopes) };
}
