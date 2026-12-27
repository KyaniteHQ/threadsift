import type { z } from "zod";

import { logFailureClass } from "./log.ts";

function refusedAfter(deadlineMs: number, answered: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const timer = setTimeout(() => {
      reject(new DOMException("The tab gave no answer", "TimeoutError"));
    }, deadlineMs);

    answered.addEventListener("abort", () => {
      clearTimeout(timer);
    });
  });
}

export async function resultInTab<Schema extends z.ZodType>(
  inject: () => Promise<ReadonlyArray<Readonly<{ result?: unknown }>>>,
  schema: Schema,
  event: string,
  deadlineMs: number,
): Promise<z.infer<Schema> | null> {
  const answered = new AbortController();

  try {
    const [injected] = await Promise.race([inject(), refusedAfter(deadlineMs, answered.signal)]);
    const parsed = schema.safeParse(injected?.result);

    if (parsed.success) return parsed.data;

    logFailureClass(event, parsed.error);

    return null;
  } catch (cause) {
    logFailureClass(event, cause);

    return null;
  } finally {
    answered.abort();
  }
}
