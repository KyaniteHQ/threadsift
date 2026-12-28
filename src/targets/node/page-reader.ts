import { Worker } from "node:worker_threads";

import type { ArticleReading } from "../../core/kernel/article.ts";
import { bestEffort } from "../../core/kernel/failure-log.ts";
import { PageReadTimeout } from "../../core/kernel/page-read-timeout.ts";
import { pageReaderOver } from "../../core/kernel/page-reader.ts";
import type {
  PageAnswer,
  PageReader,
  PageRequest,
  PageSource,
  RequestsAnswering,
} from "../../core/kernel/page-reader.ts";
import { PageUnreadable } from "../../core/kernel/page-unreadable.ts";
import { CAPACITY } from "./capacity.ts";
import { Slots } from "./slots.ts";

const WORKER_FILE = new URL("./page-reader-worker.ts", import.meta.url);

const TERMINATION_FAILURE = { event: "page-thread-termination-failed", fields: {} };

const MAX_HTML_BYTES = 5 * 1024 * 1024;

export type Reply =
  | { readonly ok: true; readonly value: PageAnswer }
  | { readonly ok: false; readonly unreadable: boolean; readonly message: string };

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
  ask(request: Readonly<RequestsAnswering<number>>, deadline: AbortSignal): Promise<number>;
  ask(
    request: Readonly<RequestsAnswering<ArticleReading>>,
    deadline: AbortSignal,
  ): Promise<ArticleReading>;
  async ask(request: Readonly<PageRequest>, deadline: AbortSignal): Promise<PageAnswer> {
    const signal = AbortSignal.any([deadline, this.shutdown.signal]);
    const release = await this.slots.acquire(signal);

    if (release === null) throw this.interrupted();

    try {
      if (signal.aborted) throw this.interrupted();

      const worker = this.takeWorker();

      let answer: Reply;
      try {
        answer = await this.read(worker, request, signal);

        if (signal.aborted) throw this.interrupted();
        if (worker.threadId !== -1) {
          worker.unref();
          this.idle.add(worker);
        }
      } catch (error) {
        await bestEffort(TERMINATION_FAILURE, () => worker.terminate());

        throw error;
      }

      if (answer.ok) return answer.value;
      if (answer.unreadable) throw new PageUnreadable();
      throw new Error(answer.message);
    } finally {
      release();
    }
  }

  private async read(
    worker: Pick<Worker, "once" | "off" | "postMessage">,
    request: Readonly<PageRequest>,
    signal: AbortSignal,
  ): Promise<Reply> {
    if (signal.aborted) throw this.interrupted();

    const { promise, resolve, reject } = Promise.withResolvers<Reply>();
    const interrupt = (): void => {
      reject(this.interrupted());
    };

    const exited = (code: number): void => {
      reject(new Error(`the page reader stopped with code ${String(code)}`));
    };
    worker.once("error", reject);
    worker.once("exit", exited);
    worker.once("message", resolve);
    signal.addEventListener("abort", interrupt, { once: true });
    try {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker_threads ports have no target origin
      worker.postMessage(request);

      return await promise;
    } finally {
      worker.off("error", reject);
      worker.off("exit", exited);
      worker.off("message", resolve);
      signal.removeEventListener("abort", interrupt);
    }
  }
}

export function threadPageReader(): PageReader & { readonly stop: () => void } {
  const threads = new PageThreads();

  return {
    ...pageReaderOver({ bytes: MAX_HTML_BYTES, tags: Number.POSITIVE_INFINITY }, threads),
    stop: () => {
      threads.stop();
    },
  };
}
