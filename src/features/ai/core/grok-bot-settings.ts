import { and, eq, exists, sql } from "drizzle-orm";

import { grokBotAddressOf } from "../../../core/contract/grok-bot-contract.ts";
import type { GrokBotInput, GrokBotView } from "../../../core/contract/grok-bot-contract.ts";
import { X_API_BUDGET_WAIT, X_API_RATE_WAIT } from "../../../core/contract/job-contract.ts";
import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { requeuingDigests } from "../../../core/digest-state/digest-sweep.ts";
import { waitingFetches, wokenJobs } from "../../../core/jobs/job-waiting.ts";
import { OWED_DIGEST_TASK, OWED_X_TASK, owedReadsDue } from "../../../core/jobs/scheduled-run.ts";
import { guardedBatch, holdsNoRow } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { grokBotChosen } from "../../../core/kernel/provider-saved.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import { grokBotSettings } from "../../../core/schema/grok-bot-tables.ts";
import { xSettings } from "../../../core/schema/schema.ts";
import { replacedBotWrites } from "./bot-task-rows.ts";

export type GrokBotPorts = Pick<Ports, "db" | "secrets">;

export type SavedGrokBot = typeof grokBotSettings.$inferSelect;

export interface OpenedGrokBot {
  readonly row: SavedGrokBot;
  readonly key: string | null;
}

type GrokBotSaveOutcome =
  | { readonly kind: "saved"; readonly view: GrokBotView }
  | { readonly kind: "secret-missing" }
  | { readonly kind: "key-needed" }
  | { readonly kind: "changed" };

export async function openedGrokBot(
  secrets: GrokBotPorts["secrets"],
  row: Readonly<SavedGrokBot> | undefined,
): Promise<OpenedGrokBot | null> {
  if (row === undefined) return null;

  return {
    row,
    key:
      secrets === null
        ? null
        : await secrets.open(row.sealedKey, SEALED_AS.grokBotKey, row.webhookUrl),
  };
}

export async function loadGrokBot(ports: Readonly<GrokBotPorts>): Promise<OpenedGrokBot | null> {
  const [row] = await ports.db.select().from(grokBotSettings).where(eq(grokBotSettings.id, 1));

  return openedGrokBot(ports.secrets, row);
}

function viewOf(
  secrets: GrokBotPorts["secrets"],
  opened: Readonly<OpenedGrokBot> | null,
): GrokBotView {
  if (opened === null) {
    return {
      configured: false,
      webhookUrl: null,
      key: secrets === null ? "no-sealing-key" : "none",
    };
  }

  const { webhookUrl } = opened.row;

  if (secrets === null) return { configured: true, webhookUrl, key: "no-sealing-key" };

  return { configured: true, webhookUrl, key: opened.key === null ? "unreadable" : "saved" };
}

export async function readGrokBot(ports: Readonly<GrokBotPorts>): Promise<GrokBotView> {
  return viewOf(ports.secrets, await loadGrokBot(ports));
}

function unchangedSince(ports: Readonly<GrokBotPorts>, opened: Readonly<OpenedGrokBot> | null) {
  if (opened === null) {
    return holdsNoRow(ports.db, grokBotSettings, sql`${grokBotSettings.id} = 1`);
  }

  const { row } = opened;

  return exists(
    ports.db
      .select({ one: sql`1` })
      .from(grokBotSettings)
      .where(
        sql`${grokBotSettings.id} = 1
          and ${grokBotSettings.webhookUrl} = ${row.webhookUrl}
          and ${grokBotSettings.sealedKey} = ${row.sealedKey}
          and ${grokBotSettings.updatedAt} = ${row.updatedAt}`,
      ),
  );
}

export async function saveGrokBot(
  ports: Readonly<GrokBotPorts & Pick<Ports, "jobs">>,
  input: Readonly<GrokBotInput>,
): Promise<GrokBotSaveOutcome> {
  const { secrets } = ports;

  if (secrets === null) return { kind: "secret-missing" };

  const opened = await loadGrokBot(ports);
  const webhookUrl = grokBotAddressOf(input.webhookUrl);

  if (input.key === undefined) {
    return opened?.key !== null && opened?.row.webhookUrl === webhookUrl
      ? { kind: "saved", view: viewOf(secrets, opened) }
      : { kind: "key-needed" };
  }

  const now = Date.now();

  const row = {
    id: 1,
    webhookUrl,
    sealedKey: await secrets.seal(input.key, SEALED_AS.grokBotKey, webhookUrl),
    updatedAt: now,
  };

  const replaced =
    opened !== null && (opened.row.webhookUrl !== webhookUrl || opened.key !== input.key);

  const written = await guardedBatch(ports.db, unchangedSince(ports, opened), [
    ports.db
      .insert(grokBotSettings)
      .values(row)
      .onConflictDoUpdate({ target: grokBotSettings.id, set: row }),
    ...(replaced ? replacedBotWrites(ports.db, now) : []),
    wokenJobs(
      ports.db,
      now,
      waitingFetches(X_API_BUDGET_WAIT, X_API_RATE_WAIT),
      holdsNoRow(ports.db, xSettings, eq(xSettings.reader, X_READER_API)),
    ),
    owedReadsDue(ports.db, OWED_X_TASK),
    owedReadsDue(ports.db, OWED_DIGEST_TASK),
    requeuingDigests(ports.db, grokBotChosen()),
  ]);

  if (!written) return { kind: "changed" };

  ports.jobs.wake();

  return { kind: "saved", view: await readGrokBot(ports) };
}

export async function removeGrokBot(
  ports: Readonly<GrokBotPorts & Pick<Ports, "jobs">>,
): Promise<{ readonly kind: "removed"; readonly view: GrokBotView } | { readonly kind: "in-use" }> {
  const idle = and(eq(grokBotSettings.id, 1), sql`not ${grokBotChosen()}`);

  const removed = await guardedBatch(
    ports.db,
    exists(
      ports.db
        .select({ one: sql`1` })
        .from(grokBotSettings)
        .where(idle),
    ),
    [
      ports.db.delete(grokBotSettings).where(idle),
      ...replacedBotWrites(ports.db, Date.now()),
      owedReadsDue(ports.db, OWED_X_TASK),
    ],
  );

  if (removed) ports.jobs.wake();

  const [kept] = await ports.db
    .select({ id: grokBotSettings.id })
    .from(grokBotSettings)
    .where(eq(grokBotSettings.id, 1));

  return kept === undefined
    ? { kind: "removed", view: viewOf(ports.secrets, null) }
    : { kind: "in-use" };
}
