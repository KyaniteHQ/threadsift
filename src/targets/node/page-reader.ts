import { Worker } from "node:worker_threads";

import type { ArticleReading } from "../../core/kernel/article.ts";
import { bestEffort } from "../../core/kernel/failure-log.ts";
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

const TERMINATION_FAILURE = { event: "page-thread-termination-failed", fields: {} };

const MAX_HTML_BYTES = 5 * 1024 * 1024;

type Answered = string | Readonly<ArticleReading>;

class PageThreads implements PageSource {
  private readonly slots = new Slots(CAPACITY.jobs);
  private readonly idle = new Set<Worker>();
  private readonly shutdown = new AbortController();

  stop(): void {
    this.shutdown.abort();
    for (const worker of this.idle) {
      void bestEffort(TERMINATION_FAILURE, () => worker.terminate());
    }
    this.idle.clear();
  }

  private takeWorker(): Worker {
    const { value: idle } = this.idle.values().next();

    if (idle !== undefined) {
      this.idle.delete(idle);
      idle.ref();

      return idle;
    }

    const worker = new Worker(WORKER_FILE);
    const forget = (): void => {
      this.idle.delete(worker);
    };

    worker.once("error", forget);
    worker.once("exit", forget);

    return worker;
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

      const worker = this.takeWorker();

      try {
        const answer = await this.read(worker, request, signal);

        if (signal.aborted) throw this.interrupted();
        if (worker.threadId !== -1) {
          worker.unref();
          this.idle.add(worker);
        }

        return answer;
      } catch (error) {
        await bestEffort(TERMINATION_FAILURE, () => worker.terminate());

        throw error;
      }
    } finally {
      release();
    }
  }

  private async read(
    worker: Pick<Worker, "once" | "off" | "postMessage">,
    request: Readonly<PageRequest>,
    signal: AbortSignal,
  ): Promise<Answered> {
    const { promise, resolve, reject } = Promise.withResolvers<Answered>();
    const interrupt = (): void => {
      reject(this.interrupted());
    };

    const exited = (code: number): void => {
      reject(new Error(`the page reader stopped with code ${String(code)}`));
    };
    const replied = (answer: Reply): void => {
      if (answer.ok) resolve(answer.value);
      else if (answer.unreadable) reject(new PageUnreadable());
      else reject(new Error(answer.message));
    };

    worker.once("error", reject);
    worker.once("exit", exited);
    worker.once("message", replied);
    signal.addEventListener("abort", interrupt, { once: true });
    try {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker_threads ports have no target origin
      worker.postMessage(request);

      return await promise;
    } finally {
      worker.off("error", reject);
      worker.off("exit", exited);
      worker.off("message", replied);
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
