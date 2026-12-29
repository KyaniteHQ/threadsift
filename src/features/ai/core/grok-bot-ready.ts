import { allowedGrokBotUrl } from "../../../core/contract/grok-bot-contract.ts";
import type { GrokBotUnreadyReason } from "../../../core/contract/grok-bot-contract.ts";
import { grokBotRead, openedGrokBot } from "./grok-bot-settings.ts";
import type { GrokBotPorts, OpenedGrokBot, SavedGrokBot } from "./grok-bot-settings.ts";

export { grokBotRead } from "./grok-bot-settings.ts";

export interface ReadyGrokBot extends OpenedGrokBot {
  readonly key: string;
}

export type GrokBotConnection =
  | ({ readonly kind: "ready" } & ReadyGrokBot)
  | { readonly kind: "unready"; readonly reason: GrokBotUnreadyReason };

export function connectionOf(
  secrets: GrokBotPorts["secrets"],
  opened: Readonly<OpenedGrokBot> | null,
): GrokBotConnection {
  if (secrets === null) return { kind: "unready", reason: "secret-missing" };

  if (opened === null) return { kind: "unready", reason: "not-configured" };

  const { row, key } = opened;

  if (key === null) return { kind: "unready", reason: "unreadable" };

  if (!allowedGrokBotUrl(row.webhookUrl)) return { kind: "unready", reason: "refused" };

  return { kind: "ready", row, key };
}

export async function openedConnection(
  secrets: GrokBotPorts["secrets"],
  row: Readonly<SavedGrokBot> | undefined,
): Promise<GrokBotConnection> {
  return connectionOf(secrets, await openedGrokBot(secrets, row));
}

export async function grokBotConnection(ports: Readonly<GrokBotPorts>): Promise<GrokBotConnection> {
  const [row] = await grokBotRead(ports.db);

  return openedConnection(ports.secrets, row);
}

export function unreadyAsProvider(
  reason: GrokBotUnreadyReason,
): "secret-missing" | "not-configured" {
  return reason === "secret-missing" || reason === "unreadable"
    ? "secret-missing"
    : "not-configured";
}

export function unreadyAsSave(
  reason: GrokBotUnreadyReason,
): "secret-missing" | "unreadable" | "not-configured" {
  return reason === "refused" ? "not-configured" : reason;
}
