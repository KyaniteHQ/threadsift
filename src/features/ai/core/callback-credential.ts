import { and, eq } from "drizzle-orm";

import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { CanonicalNumberTextSchema } from "../../../core/contract/canonical-number.ts";
import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import type { SyncCrypto } from "../../../core/contract/sync-crypto.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import { bearerOf } from "../../access/core/bearer.ts";

const CALLBACK_PREFIX = "tst_";

const CALLBACK_BYTES = 32;

const CREDENTIAL = /^tst_[A-Za-z0-9_-]+$/u;

interface CallbackCredential {
  readonly value: string;
  readonly hash: string;
}

interface Presented {
  readonly id: string | undefined;
  readonly authorization: string | undefined;
}

export function newCallbackCredential(crypto: SyncCrypto): CallbackCredential {
  const value = `${CALLBACK_PREFIX}${randomSecret(CALLBACK_BYTES)}`;

  return { value, hash: digestOf(crypto, value) };
}

export async function callbackTaskOf(
  { db, crypto }: Readonly<{ db: Database; crypto: SyncCrypto }>,
  { id, authorization }: Readonly<Presented>,
): Promise<AiTaskRow | null> {
  const bearer = authorization === undefined ? null : bearerOf(authorization, "callback");

  if (bearer?.kind !== "token" || !CREDENTIAL.test(bearer.value)) return null;

  const taskId = CanonicalNumberTextSchema.safeParse(id);

  if (!taskId.success) return null;

  const [task] = await db
    .select()
    .from(aiTasks)
    .where(
      and(eq(aiTasks.id, taskId.data), eq(aiTasks.callbackHash, digestOf(crypto, bearer.value))),
    );

  return task ?? null;
}
