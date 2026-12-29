import assert from "node:assert/strict";

import type { TestContext } from "vitest";

import {
  X_API_CHECK_LIMIT_MICROS,
  X_API_DAY_LIMIT_MICROS,
  X_API_ITEM_LIMIT_MICROS,
  X_API_POST_MICROS,
  X_API_PROBLEMS,
} from "../src/core/contract/x-api-contract.ts";
import { sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { absent } from "./x-api-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread, withQuote } from "./x-thread-fixtures.ts";

export const JOB = "7";

export const X_API_DEFAULT_LIMITS = {
  checkLimitMicros: X_API_CHECK_LIMIT_MICROS,
  itemLimitMicros: X_API_ITEM_LIMIT_MICROS,
  dayLimitMicros: X_API_DAY_LIMIT_MICROS,
};

export const removalOf = (id: string) => JSON.stringify({ id, action: "delete" });

export async function xAnswering(
  t: TestContext,
  instance: Instance,
  removed: ReadonlyArray<string>,
  unreadable: ReadonlyArray<string> = [],
) {
  const server = await listening((request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === "/2/tweets") {
      const asked = url.searchParams.get("ids")?.split(",") ?? [];
      const gone = asked.filter((id) => removed.includes(id));

      const failed = asked.filter((id) => unreadable.includes(id));

      return Response.json({
        data: asked
          .filter((id) => !gone.includes(id) && !failed.includes(id))
          .map((id) => ({ id })),
        errors: [
          ...gone.flatMap((id) => absent(id, "resource-not-found").errors),
          ...failed.map((id) => ({
            type: `${X_API_PROBLEMS}resource-unavailable`,
            resource_id: id,
          })),
        ],
      });
    }

    if (url.pathname === "/results") {
      return new Response(removed.map((id) => removalOf(id)).join("\n"));
    }

    return url.pathname === `/2/compliance/jobs/${JOB}`
      ? Response.json({
          data: { id: JOB, status: "complete", download_url: `${url.origin}/results` },
        })
      : new Response(null, { status: 500 });
  });

  t.onTestFinished(() => server.stop());

  const { config } = instance.core;

  Object.assign(config, { xApiOrigin: server.url });
  Object.assign(instance.core, { secrets: await sealedSecrets(SECRET_KEY) });
  assert.equal(
    (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
    200,
  );
}

export async function checkedInstance(
  t: TestContext,
  {
    removed = [],
    unreadable = [],
  }: Readonly<{ removed?: ReadonlyArray<string>; unreadable?: ReadonlyArray<string> }> = {},
) {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  await xAnswering(t, instance, removed, unreadable);

  return instance;
}

export async function limitedToOnePost(instance: Instance) {
  const saved = await instance.send("PUT", "/api/settings/x-api/limits", {
    ...X_API_DEFAULT_LIMITS,
    checkLimitMicros: X_API_POST_MICROS,
    previous: X_API_DEFAULT_LIMITS,
  });

  assert.equal(saved.status, 200, saved.body);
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
