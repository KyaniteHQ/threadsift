import { mkdirSync } from "node:fs";
import { createServer, request as forwardRequest } from "node:http";
import type { RequestListener } from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import {
  ItemDetailResponseSchema,
  ItemListResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { INSTANCE_CALL_DEADLINE_MS } from "../src/core/contract/request-waits.ts";
import { ROOT } from "./extension-files.ts";
import { startInstance } from "./sample-instance/instance.ts";
import type { Instance } from "./sample-instance/instance.ts";
import { KEEP_ALIVE_MS, onFreePort, stopped } from "./sample-instance/loopback.ts";
import type { Resources } from "./sample-instance/resources.ts";

export const ARTICLE_HOST = "article.test";

const SENTENCE = "The Extension check saves this sentence from the tab it reads.";
const TEXT_WAIT_MS = 30_000;
const POLL_MS = 250;
const FORWARD_MS = 60_000;
const SAVE_ROUTE = "/api/v1/items";
const HOLD_MS = INSTANCE_CALL_DEADLINE_MS / 2;

class SaveTargetFailed extends Error {}

export interface SaveTarget {
  readonly base: string;
  readonly token: string;
  readonly address: (path: string) => string;
  readonly twoSavesAtOnce: () => Promise<void>;
  readonly expectOneItem: (address: string) => Promise<void>;
  readonly holdNextSave: () => Promise<void>;
}

function articlePage(path: string): string {
  const title = `Extension check article ${path.replaceAll(/[^a-z]/gu, "")}`;
  const paragraph = `<p>${title}. ${SENTENCE} It holds enough prose for the page reader to keep it as the article.</p>`;

  return `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><article><h1>${title}</h1>${paragraph.repeat(8)}</article></main></body></html>`;
}

const serveArticle: RequestListener = (request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(articlePage(request.url ?? "/"));
};

async function listen(
  handler: RequestListener,
  label: string,
  held: Readonly<Resources>,
): Promise<number> {
  const { server, port } = await onFreePort(() =>
    createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, handler),
  );

  held.own(server, label, stopped);

  return port;
}

function forwarding(host: string, port: string): RequestListener {
  return (request, response) => {
    const sent = forwardRequest(
      {
        host,
        port,
        method: request.method,
        path: request.url,
        headers: request.headers,
        signal: AbortSignal.timeout(FORWARD_MS),
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 0, answer.headers);
        answer.pipe(response);
      },
    );

    sent.on("error", () => {
      response.destroy();
    });
    request.pipe(sent);
  };
}

function pairingForwarder(instanceBase: string) {
  const { hostname, port } = new URL(instanceBase);
  const pass = forwarding(hostname, port);
  const held: Array<() => void> = [];
  const paired = Promise.withResolvers<void>();
  let pairing = true;
  let arrived: (() => void) | null = null;

  const holdNextSave = (): Promise<void> =>
    new Promise((resolve) => {
      arrived = resolve;
    });

  const handler: RequestListener = (request, response) => {
    if (arrived !== null && request.method === "POST" && request.url === SAVE_ROUTE) {
      arrived();
      arrived = null;

      return;
    }

    if (!pairing || request.method !== "POST" || request.url !== SAVE_ROUTE) {
      pass(request, response);

      return;
    }

    held.push(() => {
      pass(request, response);
    });

    if (held.length < 2) return;

    pairing = false;
    paired.resolve();
    for (const release of held.splice(0)) release();
  };

  const twoSavesAtOnce = async (): Promise<void> => {
    const timer = setTimeout(() => {
      paired.reject(
        new SaveTargetFailed(
          `${String(held.length)} Save request reached the forwarder within ${String(HOLD_MS)} ms, not 2 at once`,
        ),
      );
    }, HOLD_MS);

    try {
      await paired.promise;
    } finally {
      clearTimeout(timer);
      pairing = false;
      for (const release of held.splice(0)) release();
    }
  };

  return { handler, twoSavesAtOnce, holdNextSave };
}

function remainingSignal(deadline: number): AbortSignal {
  return AbortSignal.timeout(Math.max(1, deadline - Date.now()));
}

async function agentToken(instance: Readonly<Instance>): Promise<string> {
  const created = await instance.send("POST", "/api/tokens", {
    name: "Extension check",
    scopes: ["read", "add", "delete"],
    dailyBudget: 1,
  });

  return CreatedTokenResponseSchema.parse(created).value;
}

async function capturedText(
  instance: Readonly<Instance>,
  id: number,
  deadline: number,
): Promise<string | null> {
  const answer = await instance.send(
    "GET",
    `/api/v1/items/${String(id)}`,
    undefined,
    remainingSignal(deadline),
  );
  const { postText } = ItemDetailResponseSchema.parse(answer).item;

  if (postText !== null || Date.now() + POLL_MS > deadline) return postText;
  await delay(POLL_MS);

  return capturedText(instance, id, deadline);
}

async function expectOneItem(instance: Readonly<Instance>, address: string): Promise<void> {
  const deadline = Date.now() + TEXT_WAIT_MS;
  const listed = await instance.send("GET", SAVE_ROUTE, undefined, remainingSignal(deadline));
  const { items } = ItemListResponseSchema.parse(listed);
  const [item, ...others] = items;

  if (item === undefined || others.length > 0 || item.originalUrl !== address) {
    const kept = items.map(({ originalUrl }) => originalUrl).join(", ");

    throw new SaveTargetFailed(
      `The Instance holds ${kept || "no Item"}, not one Item for ${address}`,
    );
  }

  const text = await capturedText(instance, item.id, deadline);

  if (text?.includes(SENTENCE) !== true) {
    throw new SaveTargetFailed(
      `Item ${String(item.id)} lacks the captured text after ${String(TEXT_WAIT_MS)} ms`,
    );
  }

  process.stdout.write(`The Instance holds one Item for ${address}, with the captured text\n`);
}

export async function startSaveTarget(
  work: string,
  held: Readonly<Resources>,
): Promise<SaveTarget> {
  const scratch = join(work, "instance");

  mkdirSync(scratch);

  const [instance, articlePort] = await Promise.all([
    startInstance(ROOT, scratch, held),
    listen(serveArticle, "article server", held),
  ]);
  const forwarder = pairingForwarder(instance.base);
  const forwarderPort = await listen(forwarder.handler, "forwarder", held);

  return {
    base: `http://127.0.0.1:${String(forwarderPort)}`,
    token: await agentToken(instance),
    address: (path) => `http://${ARTICLE_HOST}:${String(articlePort)}${path}`,
    twoSavesAtOnce: forwarder.twoSavesAtOnce,
    holdNextSave: forwarder.holdNextSave,
    expectOneItem: (address) => expectOneItem(instance, address),
  };
}
