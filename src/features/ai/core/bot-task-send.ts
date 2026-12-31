import type { SQL } from "drizzle-orm";

import { failedAiTask, sentAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type { AiRefusal } from "../../../core/contract/ai-contract.ts";
import type { WebhookBody } from "../../../core/contract/grok-bot-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import type { SentTask, KindFace } from "./ai-kind-types.ts";
import { kindForBot } from "./bot-task-kinds.ts";
import { postToGrokBot } from "./grok-bot-post.ts";
import { grokBotConnection } from "./grok-bot-ready.ts";

type SendPorts = Pick<JobPorts, "db" | "secrets" | "network">;

type Sending = Readonly<{ claim: SQL | undefined; taskId: number }>;

type BotSend =
  | { readonly kind: "sent" }
  | { readonly kind: "unchanged" }
  | { readonly kind: "failed"; readonly reason: AiRefusal; readonly status: number | null };

const REFUSAL_OF_RESULT = {
  "wrong-key": "wrong-key",
  "not-found": "unreachable",
  "bot-error": "unreachable",
  unreachable: "unreachable",
  timeout: "timeout",
  refused: "refused",
  "not-configured": "not-configured",
  "secret-missing": "secret-missing",
  unreadable: "secret-missing",
} as const satisfies Readonly<Record<string, AiRefusal>>;

type FailedResult = keyof typeof REFUSAL_OF_RESULT;

async function failedSend(
  ports: Readonly<SendPorts>,
  { claim, taskId }: Readonly<Sending>,
  failure: Readonly<{ result: FailedResult; status: number | null }>,
): Promise<BotSend> {
  const reason = REFUSAL_OF_RESULT[failure.result];

  const [failed] = await failedAiTask(
    ports.db,
    taskId,
    { reason, status: failure.status },
    claim,
  ).returning();

  return failed === undefined
    ? { kind: "unchanged" }
    : { kind: "failed", reason, status: failure.status };
}

function webhookBodyOf(
  kind: Pick<KindFace, "describe">,
  { task, token }: Readonly<{ task: SentTask; token: string }>,
): string | null {
  if (kind.describe(task.context ?? "") === null) return null;

  const body: WebhookBody = {
    taskId: task.id,
    kind: kindForBot(task.kind),
    callbackToken: token,
  };

  return JSON.stringify(body);
}

export async function sendBotTask(
  ports: Readonly<SendPorts>,
  {
    kind,
    task,
    token,
    claim,
    signal,
  }: Readonly<{
    kind: Pick<KindFace, "describe">;
    task: SentTask;
    token: string;
    claim: SQL | undefined;
    signal: AbortSignal | null;
  }>,
): Promise<BotSend> {
  const sending = { claim, taskId: task.id };
  const body = webhookBodyOf(kind, { task, token });

  if (body === null) return failedSend(ports, sending, { result: "refused", status: null });

  const connection = await grokBotConnection(ports);

  if (connection.kind === "unready") {
    return failedSend(ports, sending, { result: connection.reason, status: null });
  }

  const { result, status } = await postToGrokBot(ports.network, connection, { body, signal });

  report("grok-bot-send", { taskId: task.id, result, status: status ?? "none" });

  if (result !== "ok") return failedSend(ports, sending, { result, status });

  await evenIfOvertaken(sentAiTask(ports.db, task.id, Date.now(), claim));

  return { kind: "sent" };
}
