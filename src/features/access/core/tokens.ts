import { and, desc, eq, exists, sql, isNull, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { z } from "zod";

import type {
  CreatedToken,
  CreateTokenRequestSchema,
  Token,
} from "../../../core/contract/access-wire.ts";
import {
  ScopeListSchema,
  DEFAULT_TOKEN_BUDGET,
  UNREADABLE_SCOPES,
} from "../../../core/contract/agent-token-contract.ts";
import type { Scope } from "../../../core/contract/agent-token-contract.ts";
import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import { isLongAgo } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardedWrite } from "../../../core/kernel/guards.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { listText, longAgo } from "../../../core/kernel/sql-expressions.ts";
import { agentTokens, threadsiftBot } from "../../../core/schema/schema.ts";
import type { AgentTokenRow } from "../../../core/schema/schema.ts";
import { budgetOf, tokenItemsToday } from "./agent-token-budget.ts";
import { sessionIsLive } from "./sessions.ts";

const TOKEN_BYTES = 32;
const TOKEN_PREFIX = "tsa_";
const LAST_USE_STEP_MS = 3_600_000;

const summary = {
  id: agentTokens.id,
  name: agentTokens.name,
  createdAt: agentTokens.createdAt,
  lastUsedAt: agentTokens.lastUsedAt,
  scopes: agentTokens.scopes,
  dailyBudget: agentTokens.dailyBudget,
};

type SummaryRow = Omit<AgentTokenRow, "digest"> & {
  readonly added: number;
  readonly botInstall: boolean;
};

function scopesOf(tokenId: number, stored: AgentTokenRow["scopes"]): ReadonlyArray<Scope> | null {
  const scopes = parsedJson(ScopeListSchema, stored);

  if (scopes === null) report("token-scopes-unreadable", { tokenId });

  return scopes;
}

function summaryOf(
  { dailyBudget, added, ...row }: Readonly<SummaryRow>,
  now: number,
): Readonly<Token> {
  return {
    ...row,
    scopes: scopesOf(row.id, row.scopes) ?? UNREADABLE_SCOPES,
    budget: budgetOf(dailyBudget, added, now),
  };
}

function summaries(ports: Ports, now: number) {
  return ports.db
    .select({
      ...summary,
      added: tokenItemsToday(ports.db, agentTokens.id, now),
      botInstall: sql<boolean>`${exists(
        ports.db
          .select({ one: sql`1` })
          .from(threadsiftBot)
          .where(eq(threadsiftBot.tokenId, agentTokens.id)),
      )}`.mapWith(Boolean),
    })
    .from(agentTokens);
}

function createdOf(
  token: Readonly<Omit<SummaryRow, "added" | "botInstall">>,
  scopes: ReadonlyArray<Scope>,
) {
  return { ...summaryOf({ ...token, added: 0, botInstall: false }, Date.now()), scopes };
}

export async function createToken(
  ports: Ports,
  sessionId: string,
  {
    name,
    scopes,
    dailyBudget = DEFAULT_TOKEN_BUDGET,
    alongside = () => [],
  }: Readonly<
    z.infer<typeof CreateTokenRequestSchema> & {
      alongside?: (digest: string) => ReadonlyArray<BatchItem<"sqlite">>;
    }
  >,
): Promise<{ readonly token: Readonly<CreatedToken>; readonly value: string } | null> {
  const value = `${TOKEN_PREFIX}${randomSecret(TOKEN_BYTES)}`;
  const held = [...new Set(scopes)];

  const digest = digestOf(ports.crypto, value);

  const insert = ports.db
    .insert(agentTokens)
    .values({
      name,
      digest,
      createdAt: Date.now(),
      scopes: JSON.stringify(held),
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

  return { token: createdOf(token, held), value };
}

export async function listTokens(ports: Ports): Promise<Array<Readonly<Token>>> {
  const now = Date.now();

  const rows = await summaries(ports, now).orderBy(
    desc(agentTokens.createdAt),
    desc(agentTokens.id),
  );

  return rows.map((row) => summaryOf(row, now));
}

export async function changeBudget(
  ports: Ports,
  sessionId: string,
  id: number,
  dailyBudget: number | null,
): Promise<Readonly<Token> | undefined | null> {
  const now = Date.now();

  const changed = await guardedWrite(
    ports.db,
    sessionIsLive(ports.crypto, sessionId),
    ports.db
      .update(agentTokens)
      .set({ dailyBudget })
      .where(eq(agentTokens.id, id))
      .returning({ id: agentTokens.id }),
    [],
  );

  if (changed === null) return null;
  if (changed.length === 0) return undefined;

  const [row] = await summaries(ports, now).where(eq(agentTokens.id, id));

  return row === undefined ? undefined : summaryOf(row, now);
}

export function revokeAllTokens(db: Database) {
  return db.delete(agentTokens);
}

export async function revokeConfirmedTokens(
  db: Database,
  ids: ReadonlyArray<number>,
): Promise<boolean> {
  const expected = listText([...new Set(ids)].toSorted((a, b) => a - b));
  const stored = sql`(select json_group_array(id) from (select id from ${agentTokens} order by id))`;
  const revoked = await revokeAllTokens(db)
    .where(sql`${stored} = ${expected}`)
    .returning({ id: agentTokens.id });
  return revoked.length > 0;
}

export async function revokeToken(
  ports: Ports,
  sessionId: string,
  id: number,
): Promise<boolean | null> {
  const revoked = await guardedWrite(
    ports.db,
    sessionIsLive(ports.crypto, sessionId),
    ports.db.delete(agentTokens).where(eq(agentTokens.id, id)).returning({ id: agentTokens.id }),
    [],
  );

  return revoked === null ? null : revoked.length > 0;
}

export interface VerifiedToken {
  readonly id: number;
  readonly name: string;
  readonly scopes: ReadonlyArray<Scope>;
}

export async function verifyToken(ports: Ports, value: string): Promise<VerifiedToken | undefined> {
  const now = Date.now();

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

  if (row.lastUsedAt === null || isLongAgo(row.lastUsedAt, LAST_USE_STEP_MS, now)) {
    await evenIfOvertaken(
      ports.db
        .update(agentTokens)
        .set({ lastUsedAt: now })
        .where(
          and(
            eq(agentTokens.id, row.id),
            or(
              isNull(agentTokens.lastUsedAt),
              longAgo(agentTokens.lastUsedAt, LAST_USE_STEP_MS, now),
            ),
          ),
        ),
    );
  }

  return { id: row.id, name: row.name, scopes: scopesOf(row.id, row.scopes) ?? [] };
}
