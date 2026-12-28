import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { TaskReadSchema } from "../src/features/ai/core/ai-task-read.ts";
import { botInstance, relatedLibrary } from "./bot-task-fixtures.ts";
import type { BotLibrary } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";

export interface ReadWorld {
  readonly instance: Instance;
  readonly library: BotLibrary;
  readonly agentToken: string;
}

export async function readWorld(): Promise<ReadWorld> {
  await using cleanup = new AsyncDisposableStack();
  const instance = await botInstance();

  cleanup.defer(() => instance.close());

  const library = await relatedLibrary(instance);

  const { value } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
    name: "task-read",
    scopes: ["read", "add"],
  });

  cleanup.move();

  return { instance, library, agentToken: value };
}

export function readOf(
  instance: Instance,
  id: number | string,
  authorization: string | null,
  cookie = "",
): Promise<Response> {
  const headers = new Headers({ cookie });

  if (authorization !== null) headers.set("authorization", `Bearer ${authorization}`);

  return instance.fetch(`/api/ai-tasks/${String(id)}`, { headers });
}

export async function readTask(instance: Instance, task: Readonly<{ id: number; token: string }>) {
  const response = await readOf(instance, task.id, task.token);
  const text = await response.text();

  return { response, text, read: TaskReadSchema.parse(JSON.parse(text)) };
}
