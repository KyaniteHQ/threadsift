import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import { allowedGrokBotUrl } from "../../../core/contract/grok-bot-contract.ts";
import type { GrokBotUnreadyReason } from "../../../core/contract/grok-bot-contract.ts";
import { loadGrokBot } from "./grok-bot-settings.ts";
import type { GrokBotPorts, OpenedGrokBot } from "./grok-bot-settings.ts";

export interface ReadyGrokBot extends OpenedGrokBot {
  readonly key: string;
}

type GrokBotConnection =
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

export async function grokBotConnection(ports: Readonly<GrokBotPorts>): Promise<GrokBotConnection> {
  return connectionOf(ports.secrets, await loadGrokBot(ports));
}

export function unreadyAsProvider(
  reason: GrokBotUnreadyReason,
): Exclude<ModelAi["readiness"], "ready"> {
  return reason === "secret-missing" || reason === "unreadable"
    ? "secret-missing"
    : "not-configured";
}

export function unreadyAsSave(
  reason: GrokBotUnreadyReason,
): Exclude<GrokBotUnreadyReason, "refused"> {
  return reason === "refused" ? "not-configured" : reason;
}
