import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import {
  ItemDetailResponseSchema,
  ItemListResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { ROOT } from "./extension-files.ts";
import { startInstance } from "./readme-images/instance.ts";
import type { Instance } from "./readme-images/instance.ts";
import { onFreePort } from "./readme-images/loopback.ts";
import type { Resources } from "./readme-images/resources.ts";

export const ARTICLE_HOST = "article.test";

const SENTENCE = "The Extension check saves this sentence from the tab it reads.";
const TEXT_WAIT_MS = 30_000;
const POLL_MS = 250;

class SaveTargetFailed extends Error {}

export interface SaveTarget {
  readonly base: string;
  readonly token: string;
  readonly address: (path: string) => string;
  readonly expectOneItem: (address: string) => Promise<void>;
}

function articlePage(path: string): string {
  const title = `Extension check article ${path.replaceAll(/[^a-z]/gu, "")}`;
  const paragraph = `<p>${title}. ${SENTENCE} It holds enough prose for the page reader to keep it as the article.</p>`;

  return `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><article><h1>${title}</h1>${paragraph.repeat(8)}</article></main></body></html>`;
}

async function serveArticles(held: Readonly<Resources>): Promise<number> {
  const { server, port } = await onFreePort(() =>
    createServer((request, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(articlePage(request.url ?? "/"));
    }),
  );

  held.own(server, "article server", async (open) => {
    open.closeAllConnections();
    await new Promise<void>((resolve) => {
      open.close(() => {
        resolve();
      });
    });
  });

  return port;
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
  const { postText } = ItemDetailResponseSchema.parse(
    await instance.send("GET", `/api/items/${String(id)}`),
  ).item;

  if (postText !== null || Date.now() > deadline) return postText;
  await delay(POLL_MS);

  return capturedText(instance, id, deadline);
}

async function expectOneItem(instance: Readonly<Instance>, address: string): Promise<void> {
  const { items } = ItemListResponseSchema.parse(await instance.send("GET", "/api/items"));
  const [item, ...others] = items;

  if (item === undefined || others.length > 0 || item.originalUrl !== address) {
    const held = items.map(({ originalUrl }) => originalUrl).join(", ");

    throw new SaveTargetFailed(
      `The Instance holds ${held || "no Item"}, not one Item for ${address}`,
    );
  }

  const text = await capturedText(instance, item.id, Date.now() + TEXT_WAIT_MS);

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

  const [instance, port] = await Promise.all([
    startInstance(ROOT, scratch, held),
    serveArticles(held),
  ]);

  return {
    base: instance.base,
    token: await agentToken(instance),
    address: (path) => `http://${ARTICLE_HOST}:${String(port)}${path}`,
    expectOneItem: (address) => expectOneItem(instance, address),
  };
}
