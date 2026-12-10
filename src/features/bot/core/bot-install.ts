import { and, eq, sql } from "drizzle-orm";

import { DEFAULT_TOKEN_BUDGET } from "../../../core/contract/agent-token-contract.ts";
import {
  BOT_TOKEN_NAME,
  botTokenScopes,
  releaseNumber,
  type BotInstallAnswer,
  type BotInstallReport,
  type BotState,
  type BotUpdateView,
} from "../../../core/contract/bot-install-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { AUTO_INSTALL_DEFAULT, agentTokens, threadsiftBot } from "../../../core/kernel/schema.ts";
import { createToken } from "../../access/core/tokens.ts";
import { EXPECTED_BOT_RELEASE } from "./expected-bot-release.ts";

type BotInstallPorts = Pick<Ports, "db">;

type BotRow = typeof threadsiftBot.$inferSelect;

function stateOf(expected: string, row: Readonly<BotRow> | undefined): BotState {
  if (
    row === undefined ||
    row.version === null ||
    row.skillVersion === null ||
    row.reportedAt === null
  ) {
    return { state: "unreported" };
  }

  const { version, skillVersion: skill, reportedAt } = row;

  if (version === expected) {
    return skill === expected
      ? { state: "current", version, reportedAt }
      : { state: "skill-waits", version, reportedAt, skill };
  }

  if (releaseNumber(version) > releaseNumber(expected)) {
    return { state: "ahead", version, reportedAt };
  }

  return row.refused === expected
    ? { state: "refused", version, reportedAt }
    : { state: "waits", version, reportedAt };
}

function viewOf(row: Readonly<BotRow> | undefined): BotUpdateView {
  return {
    expected: EXPECTED_BOT_RELEASE.tag,
    autoInstall: row?.autoInstall ?? AUTO_INSTALL_DEFAULT,
    bot: stateOf(EXPECTED_BOT_RELEASE.tag, row),
  };
}

export async function readBotUpdate({ db }: Readonly<BotInstallPorts>): Promise<BotUpdateView> {
  const [row] = await db.select().from(threadsiftBot).where(eq(threadsiftBot.id, 1));

  return viewOf(row);
}

export async function saveBotUpdate(
  { db }: Readonly<BotInstallPorts>,
  autoInstall: boolean,
): Promise<BotUpdateView> {
  const [row] = await db
    .insert(threadsiftBot)
    .values({ id: 1, autoInstall })
    .onConflictDoUpdate({ target: threadsiftBot.id, set: { autoInstall } })
    .returning();

  return viewOf(row);
}

export function createBotToken(
  ports: Ports,
  sessionId: string,
  read: boolean,
): ReturnType<typeof createToken> {
  return createToken(
    ports,
    sessionId,
    BOT_TOKEN_NAME,
    botTokenScopes(read),
    DEFAULT_TOKEN_BUDGET,
    (digest) => [
      ports.db
        .insert(threadsiftBot)
        .values({
          id: 1,
          tokenId: sql`(select ${agentTokens.id} from ${agentTokens} where ${agentTokens.digest} = ${digest})`,
        })
        .onConflictDoUpdate({ target: threadsiftBot.id, set: { tokenId: sql`excluded.token_id` } }),
    ],
  );
}

export async function reportBotInstall(
  { db }: Readonly<BotInstallPorts>,
  tokenId: number,
  { version, skill, refused }: Readonly<BotInstallReport>,
  reportedAt: number,
): Promise<BotInstallAnswer | null> {
  const [row] = await db
    .update(threadsiftBot)
    .set({ version, skillVersion: skill, refused, reportedAt })
    .where(and(eq(threadsiftBot.id, 1), eq(threadsiftBot.tokenId, tokenId)))
    .returning({ autoInstall: threadsiftBot.autoInstall });

  return row === undefined
    ? null
    : { expected: EXPECTED_BOT_RELEASE, autoInstall: row.autoInstall };
}
