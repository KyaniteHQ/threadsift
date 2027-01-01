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

export const SCHEDULED = {
  id: 1,
  trigger: "schedule",
  run: "scheduled",
  jobName: "threadsift",
  slice: "all",
  ids: 0,
  looked: 0,
  removed: 0,
  refreshed: 0,
  attempts: 0,
  reservedMicros: 0,
} as const;

export const X_API_DEFAULT_LIMITS = {
  checkLimitMicros: X_API_CHECK_LIMIT_MICROS,
  itemLimitMicros: X_API_ITEM_LIMIT_MICROS,
  dayLimitMicros: X_API_DAY_LIMIT_MICROS,
};

export const removalOf = (id: string, reason?: string) =>
  JSON.stringify({ id, action: "delete", reason });

interface XAnswers {
  readonly removed?: ReadonlyArray<string>;
  readonly hidden?: ReadonlyArray<string>;
  readonly unreadable?: ReadonlyArray<string>;
  readonly balance?: () => number;
  readonly uploadOrigin?: string;
  readonly downloadOrigin?: string;
}

function lookedUp(
  asked: ReadonlyArray<string>,
  { removed = [], hidden = [], unreadable = [] }: Readonly<XAnswers>,
) {
  return {
    data: asked.flatMap((id) =>
      [...removed, ...hidden, ...unreadable].includes(id) ? [] : [{ id }],
    ),
    errors: asked.flatMap((id) => {
      if (removed.includes(id)) return absent(id, "resource-not-found").errors;
      if (hidden.includes(id)) return absent(id, "not-authorized-for-resource").errors;

      return unreadable.includes(id)
        ? [{ type: `${X_API_PROBLEMS}resource-unavailable`, resource_id: id }]
        : [];
    }),
  };
}

export async function xAnswering(
  t: Readonly<Pick<TestContext, "onTestFinished">>,
  instance: Instance,
  answers: Readonly<XAnswers> = {},
) {
  const sent: Array<string> = [];
  let uploaded: ReadonlyArray<string> | null = null;
  let status = "complete";

  const server = await listening(async (request: Request) => {
    const { origin, pathname, searchParams } = new URL(request.url);
    const call = `${request.method} ${pathname}`;
    const job = () =>
      Response.json({
        data: {
          id: JOB,
          status,
          upload_url: `${answers.uploadOrigin ?? origin}/upload`,
          download_url: `${answers.downloadOrigin ?? origin}/results`,
        },
      });

    sent.push(call);

    switch (call) {
      case "GET /2/tweets":
        return Response.json(lookedUp(searchParams.get("ids")?.split(",") ?? [], answers));
      case "POST /2/compliance/jobs":
        status = "created";

        return job();
      case `GET /2/compliance/jobs/${JOB}`:
        return job();
      case "PUT /upload":
        uploaded = (await request.text()).trim().split("\n");
        status = "complete";

        return new Response(null, { status: 200 });
      case "GET /results":
        return new Response(
          [
            ...(answers.removed ?? []).map((id) => removalOf(id)),
            ...(answers.hidden ?? []).map((id) => removalOf(id, "suspended")),
          ].join("\n"),
        );
      case "GET /2/usage/credits":
        return answers.balance === undefined
          ? new Response(null, { status: 500 })
          : Response.json({ data: { total_balance: answers.balance() } });
      default:
        return new Response(null, { status: 500 });
    }
  });

  t.onTestFinished(() => server.stop());

  const { config } = instance.core;

  Object.assign(config, { xApiOrigin: server.url });
  Object.assign(instance.core, { secrets: await sealedSecrets(SECRET_KEY) });
  assert.equal(
    (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
    200,
  );

  return { sent, uploaded: () => uploaded };
}

export async function checkedByX(
  t: Readonly<Pick<TestContext, "onTestFinished">>,
  answers: Readonly<XAnswers> = {},
) {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  return { instance, ...(await xAnswering(t, instance, answers)) };
}

export const checkedInstance = async (t: TestContext, answers: Readonly<XAnswers> = {}) =>
  (await checkedByX(t, answers)).instance;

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
