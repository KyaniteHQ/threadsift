import type { Context } from "hono";

export async function releaseHeadBody(c: Context): Promise<void> {
  const { body } = c.res;

  if (c.req.method !== "HEAD" || body === null) return;

  await body.cancel();
  c.res = new Response(new Uint8Array(), c.res);
}
