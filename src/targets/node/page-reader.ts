import { Worker } from "node:worker_threads";

import type { ArticleReading } from "../../core/kernel/article.ts";
import { withCleanup } from "../../core/kernel/failure-log.ts";
import { PageReadTimeout } from "../../core/kernel/page-read-timeout.ts";
import {
  type PageReader,
  type PageRequest,
  type PageSource,
  type RequestsAnswering,
  pageReaderOver,
} from "../../core/kernel/page-reader.ts";
import { PageUnreadable } from "../../core/kernel/page-unreadable.ts";
import { CAPACITY } from "./capacity.ts";
import { Slots } from "./cli-slots.ts";
import type { Reply } from "./page-reader-protocol.ts";

const WORKER_FILE = new URL("./page-reader-worker.ts", import.meta.url);

const MAX_HTML_BYTES = 5 * 1024 * 1024;

type Answered = string | Readonly<ArticleReading>;

class PageThreads implements PageSource {
  private readonly slots = new Slots(CAPACITY.jobs);
  private readonly shutdown = new AbortController();

  stop(): void {
    this.shutdown.abort();
  }

  private interrupted(): Error {
    return this.shutdown.signal.aborted
      ? new Error("the page reader stopped")
      : new PageReadTimeout();
  }

  ask(request: Readonly<RequestsAnswering<string>>, deadline: AbortSignal): Promise<string>;
  ask(
    request: Readonly<RequestsAnswering<ArticleReading>>,
    deadline: AbortSignal,
  ): Promise<ArticleReading>;
  async ask(request: Readonly<PageRequest>, deadline: AbortSignal): Promise<Answered> {
    const signal = AbortSignal.any([deadline, this.shutdown.signal]);
    const release = await this.slots.acquire(signal);

    if (release === null) throw this.interrupted();

    try {
      if (signal.aborted) throw this.interrupted();

      const worker = new Worker(WORKER_FILE);

      return await withCleanup(
        { event: "page-thread-termination-failed", fields: {} },
        () => this.read(worker, request, signal),
        () => worker.terminate(),
      );
    } finally {
      release();
    }
  }

  private async read(
    worker: Pick<Worker, "once" | "postMessage">,
    request: Readonly<PageRequest>,
    signal: AbortSignal,
  ): Promise<Answered> {
    const { promise, resolve, reject } = Promise.withResolvers<Answered>();
    const interrupt = (): void => {
      reject(this.interrupted());
    };

    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker_threads ports have no target origin
    worker.postMessage(request);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      reject(new Error(`the page reader stopped with code ${String(code)}`));
    });
    worker.once("message", (answer: Reply) => {
      if (answer.ok) resolve(answer.value);
      else if (answer.unreadable) reject(new PageUnreadable());
      else reject(new Error(answer.message));
    });

    signal.addEventListener("abort", interrupt, { once: true });
    try {
      return await promise;
    } finally {
      signal.removeEventListener("abort", interrupt);
    }
  }
}

export function threadPageReader(): PageReader & { readonly stop: () => void } {
  const threads = new PageThreads();

  return {
    ...pageReaderOver(MAX_HTML_BYTES, threads),
    stop: () => {
      threads.stop();
    },
  };
}
