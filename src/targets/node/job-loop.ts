import { setTimeout } from "node:timers/promises";

import { abandonRunning, giveBackRunning, startNextDue } from "../../core/compose/jobs.ts";
import { scheduledTick } from "../../core/compose/tick.ts";
import { AI_JOB_KINDS, AI_WORK } from "../../core/contract/job-contract.ts";
import type { JobKind } from "../../core/contract/job-contract.ts";
import { NOTHING } from "../../core/contract/nothing.ts";
import { HOP_DEADLINE_MS } from "../../core/contract/request-waits.ts";
import type { JobPorts } from "../../core/jobs/job-outcome.ts";
import { bestEffort, logFailure, loggable } from "../../core/kernel/failure-log.ts";
import type { JobQueue } from "../../core/kernel/job-queue.ts";
import { savedProvider } from "../../core/kernel/provider-saved.ts";
import { CAPACITY } from "./capacity.ts";

const LOOP_POLL_MS = 5000;
const TICK_MS = 60_000;
const CONTAINER_STOP_GRACE_MS = 10_000;
const STOP_MARGIN_MS = 1000;

export const STOP_BUDGET_MS = CONTAINER_STOP_GRACE_MS - STOP_MARGIN_MS;

const STOP_WAIT_MS = Math.min(HOP_DEADLINE_MS + STOP_MARGIN_MS, STOP_BUDGET_MS);

function reportFailure(what: string, cause: unknown): void {
  logFailure("job-loop-failed", { what: loggable(what) }, cause);
}

export class JobLoop {
  readonly queue: JobQueue = {
    wake: () => {
      this.wake();
    },
    enqueue: () => {
      this.wake();

      return Promise.resolve();
    },
  };

  private life: "idle" | "running" | "stopped" = "idle";
  private ticking = false;
  private draining = false;
  private woken = false;
  private starting: Promise<void> = Promise.resolve();
  private readonly ports: () => JobPorts;
  private readonly runPorts: () => JobPorts;
  private readonly timers: Array<NodeJS.Timeout> = [];
  private readonly runs = new Set<Promise<void>>();
  private readonly inFlight = new Set<Promise<void>>();
  private aiRuns = 0;

  constructor(ports: () => JobPorts, runPorts: () => JobPorts) {
    this.ports = ports;
    this.runPorts = runPorts;
  }

  async start(): Promise<void> {
    await abandonRunning(this.ports());

    if (this.life !== "idle") return;

    this.life = "running";
    this.wake();
    this.timers.push(
      setInterval(() => {
        this.wake();
      }, LOOP_POLL_MS),
      setInterval(() => {
        this.tick();
      }, TICK_MS),
    );
  }

  private async giveBack(which: "all" | "ask-a-cli"): Promise<void> {
    await bestEffort({ event: "jobs-not-given-back", fields: {} }, () =>
      giveBackRunning(this.ports(), which),
    );
  }

  async stop(stopClis: () => void): Promise<void> {
    const ran = this.life === "running";

    this.life = "stopped";

    for (const timer of this.timers) clearInterval(timer);

    await this.starting;

    if (ran) await this.giveBack("ask-a-cli");

    stopClis();
    await this.settleWithin(STOP_WAIT_MS);

    if (ran) await this.giveBack("all");
  }

  private async settleWithin(waitMs: number): Promise<void> {
    const waiting = new AbortController();

    await Promise.race([
      this.settle().finally(() => {
        waiting.abort();
      }),
      setTimeout(waitMs, undefined, { signal: waiting.signal }).catch(NOTHING),
    ]);
  }

  private async settle(): Promise<void> {
    if (this.inFlight.size === 0) {
      return;
    }

    await Promise.all(this.inFlight);
    await this.settle();
  }

  private track(start: () => Promise<void>): void {
    const tracked = start().finally(() => {
      this.inFlight.delete(tracked);
    });

    this.inFlight.add(tracked);
  }

  private wake(): void {
    if (this.life !== "running") return;

    if (this.draining) {
      this.woken = true;

      return;
    }

    this.woken = false;
    this.draining = true;
    this.starting = this.startJobs(this.ports())
      .catch((cause: unknown) => {
        reportFailure("The job loop could not read the next job", cause);
      })
      .finally(() => {
        this.draining = false;

        if (this.woken) this.wake();
      });
    this.track(() => this.starting);
  }

  private tick(): void {
    if (this.ticking) return;

    this.ticking = true;

    const ports = this.runPorts();
    this.track(() =>
      scheduledTick(ports)
        .catch((cause: unknown) => {
          reportFailure("The minute tick failed", cause);
        })
        .finally(() => {
          this.ticking = false;
        }),
    );
  }

  private async kindsToLeave({ db }: JobPorts): Promise<ReadonlyArray<JobKind>> {
    if (this.aiRuns === 0) return [];

    const provider = await savedProvider(db);

    return provider !== null && this.aiRuns >= CAPACITY.aiTasks[provider] ? AI_JOB_KINDS : [];
  }

  private async startJobs(ports: JobPorts): Promise<void> {
    if (this.life !== "running" || this.runs.size >= CAPACITY.jobs) return;

    const job = await startNextDue(ports, this.runPorts, await this.kindsToLeave(ports));

    if (job === null) return;

    const places = AI_WORK[job.kind] ? 1 : 0;

    this.aiRuns += places;

    const run = job.finished
      .catch((cause: unknown) => {
        reportFailure(`Job ${job.id} could not be finished`, cause);
      })
      .finally(() => {
        this.runs.delete(run);
        this.aiRuns -= places;
        this.wake();
      });

    this.runs.add(run);
    this.track(() => run);

    await this.startJobs(ports);
  }
}
