import type { TestContext } from "node:test";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { attemptCreation } from "../web/src/creation-attempt.ts";
import { useTokenSection } from "../web/src/use-tokens.ts";
import { behind, drawnHook } from "./hook-page.ts";

export async function made(name: string) {
  const result = await attemptCreation(
    "/api/tokens",
    { name, scopes: ["read"] },
    CreatedTokenResponseSchema,
  );

  if (result.kind !== "created") throw new Error("the token was not created");

  return result.made;
}

export async function drawnSection(page: Readonly<Element>, t: TestContext) {
  const { instance, swap } = await behind(t);
  const drawnHere = await drawnHook(page, () => useTokenSection({ kind: "ready", view: [] }));

  t.after(drawnHere.close);

  return { instance, swap, ...drawnHere };
}

export function heldReads(
  instance: Readonly<Pick<Awaited<ReturnType<typeof behind>>["instance"], "request">>,
  swap: Awaited<ReturnType<typeof behind>>["swap"],
) {
  const reads: Array<() => void> = [];
  const state = { holding: true };

  swap(async (path, init) => {
    const answer = await instance.request(path, init);

    if (path !== "/api/tokens" || (init.method ?? "GET") !== "GET" || !state.holding) return answer;

    const held = Promise.withResolvers<void>();

    reads.push(held.resolve);
    await held.promise;

    return answer;
  });

  return { reads, state };
}
