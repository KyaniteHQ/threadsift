import type { Context } from "hono";

import { bestEffort, loggable } from "../core/kernel/failure-log.ts";

export async function releaseHeadBody(c: Context): Promise<void> {
  if (c.req.method !== "HEAD") return;

  const { body } = c.res;

  if (body === null) return;

  await bestEffort(
    { event: "head-body-not-cancelled", fields: { path: loggable(c.req.path) } },
    () => body.cancel(),
  );
  c.res = new Response(new Uint8Array(), c.res);
}
