import { z } from "zod";

import { ItemBaseSchema } from "../../src/core/contract/item-wire.ts";
import { parseLink, redditRefOf } from "../../src/core/contract/links.ts";
import { holdsInstanceAccess, instanceAnswer, instanceRequest } from "./config.ts";
import type { Config } from "./config.ts";
import { fillActive, loadConfig } from "./credentials.ts";
import { logFailure } from "./log.ts";
import { fetchThread } from "./reddit-thread.ts";
import type { ThreadTab } from "./reddit-thread.ts";
import { send } from "./save-request.ts";

const ListedSchema = z.object({ items: z.array(ItemBaseSchema.pick({ fillable: true })) });

interface Filling {
  readonly controller: AbortController;
  next: ThreadTab | null;
}

const filling = new Map<string, Filling>();

export function cancelFills(): void {
  for (const { controller } of filling.values()) controller.abort();
}

async function isWaiting(config: Readonly<Config>, url: string): Promise<boolean> {
  const reply = await instanceRequest(config, `/api/items?${new URLSearchParams({ url })}`, {
    method: "GET",
    event: "fill-lookup-failed",
  });

  if (reply.kind === "failed") return false;

  if (!reply.response.ok) {
    const refused = new Error(`the Instance refused with ${reply.response.status}`);
    logFailure("fill-lookup-failed", refused);

    return false;
  }

  const listed = await instanceAnswer(reply.response, ListedSchema);

  return listed?.items.some(({ fillable }) => fillable) === true;
}

async function fillOnce(
  config: Readonly<Config>,
  tab: Readonly<ThreadTab>,
  signal: AbortSignal,
): Promise<void> {
  if (!(await isWaiting(config, tab.url)) || signal.aborted) return;

  const fetched = await fetchThread(tab, { fill: true, signal });

  if (fetched !== null && !signal.aborted) await send(config, fetched);
}

async function mayFill({ origin }: Readonly<Config>): Promise<boolean> {
  return (await fillActive()) && (await holdsInstanceAccess(origin));
}

export async function fillOpenedThread(tab: Readonly<ThreadTab>): Promise<void> {
  if (redditRefOf(tab.url) === null) return;

  const key = parseLink(tab.url).normalizedUrl;

  const open = filling.get(key);

  if (open !== undefined) {
    open.next = tab;

    return;
  }

  const controller = new AbortController();
  const running: Filling = { controller, next: null };
  filling.set(key, running);

  try {
    const config = await loadConfig();

    if (config !== null && (await mayFill(config))) await fillOnce(config, tab, controller.signal);
  } catch (cause) {
    logFailure("fill-failed", cause);
  } finally {
    filling.delete(key);
  }

  if (running.next !== null && !controller.signal.aborted) await fillOpenedThread(running.next);
}
