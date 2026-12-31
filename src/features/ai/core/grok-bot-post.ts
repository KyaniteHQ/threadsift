import { within } from "../../../core/contract/deadline.ts";
import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { NetworkFailure } from "../../../core/kernel/network.ts";
import type { Network, NetworkFailureReason } from "../../../core/kernel/network.ts";
import type { ReadyGrokBot } from "./grok-bot-ready.ts";

type PostResult =
  | "ok"
  | "wrong-key"
  | "not-found"
  | "bot-error"
  | "timeout"
  | "unreachable"
  | NetworkFailureReason;

interface GrokBotPost {
  readonly result: PostResult;
  readonly status: number | null;
}

const ANSWER_BYTES = 16 * 1024;

const OK = 200;

const WRONG_KEY_STATUSES: ReadonlySet<number> = new Set([401, 403]);

const NOT_FOUND = 404;

function resultOfStatus(status: number): PostResult {
  if (status === OK) return "ok";

  if (WRONG_KEY_STATUSES.has(status)) return "wrong-key";

  return status === NOT_FOUND ? "not-found" : "bot-error";
}

function resultOfFailure(
  reason: NetworkFailureReason | null,
  { deadline, signal }: Readonly<{ deadline: AbortSignal; signal: AbortSignal | null }>,
): PostResult {
  if (deadline.aborted) return "timeout";

  if (reason !== null) return reason;

  return signal?.aborted === true ? "timeout" : "unreachable";
}

async function discarded(body: AsyncIterable<Uint8Array>): Promise<void> {
  let seen = 0;

  for await (const chunk of body) {
    seen += chunk.length;

    if (seen >= ANSWER_BYTES) break;
  }
}

export async function postToGrokBot(
  network: Network,
  { row, key }: Readonly<ReadyGrokBot>,
  { body, signal }: Readonly<{ body: string; signal: AbortSignal | null }>,
): Promise<GrokBotPost> {
  const deadline = AbortSignal.timeout(HOP_DEADLINE_MS);

  try {
    const response = await network.post(
      row.webhookUrl,
      body,
      within(signal ?? undefined, deadline),
      {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
        "x-automation-key": key,
      },
    );

    await bestEffort({ event: "grok-bot-answer-not-discarded", fields: {} }, () =>
      discarded(response.body),
    );

    return { result: resultOfStatus(response.status), status: response.status };
  } catch (error) {
    return {
      result: resultOfFailure(error instanceof NetworkFailure ? error.reason : null, {
        deadline,
        signal,
      }),
      status: null,
    };
  }
}
