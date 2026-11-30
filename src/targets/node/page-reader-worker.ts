import { parentPort } from "node:worker_threads";

import type { PageRequest } from "../../core/kernel/page-reader.ts";
import { PageUnreadable } from "../../core/kernel/page-unreadable.ts";
import { answerPage } from "../../features/fetch/core/page-answer.ts";
import type { Reply } from "./page-reader-protocol.ts";

if (parentPort === null) {
  throw new Error("the page reader runs only as a worker thread");
}

const parent = parentPort;

function send(answer: Readonly<Reply>): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker_threads ports have no target origin
  parent.postMessage(answer);
}

async function reply(request: Readonly<PageRequest>): Promise<void> {
  try {
    send({ ok: true, value: await answerPage(request) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "the page could not be read";

    send({ ok: false, unreadable: error instanceof PageUnreadable, message });
  }
}

parent.once("message", (message: PageRequest) => {
  void reply(message);
});
