import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { SECRET_KEY } from "./instance.ts";
import type { Instance } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { absent } from "./x-api-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread, withQuote } from "./x-thread-fixtures.ts";

export const JOB = "7";

export async function xAnswering(
  t: TestContext,
  instance: Instance,
  removed: ReadonlyArray<string>,
) {
  const server = await listening((request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === "/2/tweets") {
      const asked = url.searchParams.get("ids")?.split(",") ?? [];
      const gone = asked.filter((id) => removed.includes(id));

      return Response.json({
        errors: gone.flatMap((id) => absent(id, "resource-not-found").errors),
      });
    }

    if (url.pathname === "/results") {
      return new Response(removed.map((id) => JSON.stringify({ id, action: "delete" })).join("\n"));
    }

    return url.pathname === `/2/compliance/jobs/${JOB}`
      ? Response.json({
          data: { id: JOB, status: "complete", download_url: `${url.origin}/results` },
        })
      : new Response(null, { status: 500 });
  });

  t.after(() => server.stop());

  const { config } = instance.core;

  Object.assign(config, { xApiOrigin: server.url });
  Object.assign(instance.core, { secrets: await sealedSecrets(SECRET_KEY) });
  assert.equal(
    (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
    200,
  );
}

export async function savedPost(
  instance: Instance,
  id: string,
  { quoted, replies = [] }: Readonly<{ quoted?: string; replies?: ReadonlyArray<string> }> = {},
) {
  const content = thread(
    replies.map((answer) => reply(BigInt(answer), id)),
    { id },
  );
  const item = await xClient(instance).saved({
    url: xAddressOf(id),
    content: JSON.stringify(quoted === undefined ? content : withQuote(content, quoted)),
  });

  await instance.settledItem(item.id);

  return item.id;
}
