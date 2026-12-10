import {
  X_FETCH_DEADLINE_MS,
  X_RUN_DEADLINE_MS,
  X_SLOT_WAIT_MS,
} from "../../core/contract/request-waits.ts";
import { CAPACITY } from "./capacity.ts";
import { within } from "./cli-process.ts";
import { SURFACE_REFUSAL, internal } from "./grok-answer.ts";
import type { Refused } from "./grok-answer.ts";
import type { BinaryIdentity } from "./grok-folders.ts";
import type { GrokCli } from "./grok-process.ts";
import { UNPROVEN, afterPreflight, afterRun, keptBar, permission } from "./grok-proof.ts";
import type { EndedRun, Proof } from "./grok-proof.ts";
import { listingRun, trialOf } from "./grok-trial.ts";
import { Slots, inSlot } from "./slots.ts";

type Release = NonNullable<Awaited<ReturnType<Slots["acquire"]>>>;

export class GrokAccess {
  private readonly cli: GrokCli;
  private readonly slots = new Slots(CAPACITY.xFetches);
  private proof: Proof = UNPROVEN;
  private proving: Promise<Refused | null> | null = null;
  private fetches = 0;

  constructor(cli: GrokCli) {
    this.cli = cli;
  }

  readonly idle = (): boolean => this.fetches === 0 && this.proving === null;

  barred(binary: Readonly<BinaryIdentity>): boolean {
    return permission(this.proof, binary) === "refused";
  }

  forFetch<Result>(
    stop: AbortSignal,
    work: (run: AbortSignal) => Promise<Result>,
  ): Promise<Result | null> {
    return inSlot(this.slots, within(stop, X_SLOT_WAIT_MS), async () => {
      this.fetches += 1;

      try {
        return await work(within(stop, X_RUN_DEADLINE_MS));
      } finally {
        this.fetches -= 1;
      }
    });
  }

  forUpdate<Result>(stop: AbortSignal, work: () => Promise<Result>): Promise<Result | null> {
    return inSlot(this.slots, within(stop, X_SLOT_WAIT_MS), work);
  }

  async alone<Result>(stop: AbortSignal, work: () => Promise<Result>): Promise<Result | null> {
    const queued = within(stop, X_FETCH_DEADLINE_MS);
    const releases = await this.everySlot(queued, []);

    try {
      return releases.length === CAPACITY.xFetches ? await work() : null;
    } finally {
      for (const release of releases) release();
    }
  }

  async gate(binary: Readonly<BinaryIdentity>, signal: AbortSignal): Promise<Refused | null> {
    if (this.proving !== null) {
      await this.proving;

      return this.gate(binary, signal);
    }

    const decision = permission(this.proof, binary);

    switch (decision) {
      case "allowed":
        return this.listTools(binary, signal);
      case "refused":
        return SURFACE_REFUSAL;
      case "preflight":
        return (await this.proveOnce(binary, signal)) ?? this.unlessBarred(binary);
      default: {
        const exhaustive: never = decision;

        return exhaustive;
      }
    }
  }

  private ranWith(binary: Readonly<BinaryIdentity>, next: Readonly<Proof>): void {
    this.proof = afterRun(this.proof, binary, next);
  }

  refusedAfter(binary: Readonly<BinaryIdentity>, check: Readonly<EndedRun>): Refused {
    switch (check.kind) {
      case "barred":
        this.ranWith(binary, { kind: "refused", binary, verdict: check.verdict });

        return SURFACE_REFUSAL;
      case "discard":
      case "reprove":
        this.ranWith(binary, UNPROVEN);

        return check.refusal;
      case "keep":
        return check.refusal;
      default: {
        const exhaustive: never = check;

        return exhaustive;
      }
    }
  }

  installed(binary: Readonly<BinaryIdentity> | null): void {
    this.proof = binary === null ? UNPROVEN : { kind: "proven", binary };
  }

  private async listTools(
    binary: Readonly<BinaryIdentity>,
    signal: AbortSignal,
  ): Promise<Refused | null> {
    const listing = await listingRun(this.cli, signal);

    return listing.kind === "clean"
      ? this.unlessBarred(binary)
      : this.refusedAfter(binary, listing);
  }

  private unlessBarred(binary: Readonly<BinaryIdentity>): Refused | null {
    return this.barred(binary) ? SURFACE_REFUSAL : null;
  }

  private async everySlot(
    queued: AbortSignal,
    held: ReadonlyArray<Release>,
  ): Promise<ReadonlyArray<Release>> {
    if (held.length === CAPACITY.xFetches) return held;

    const release = await this.slots.acquire(queued);

    return release === null ? held : this.everySlot(queued, [...held, release]);
  }

  private async proveOnce(
    binary: Readonly<BinaryIdentity>,
    signal: AbortSignal,
  ): Promise<Refused | null> {
    const run = trialOf(this.cli, signal).then(({ result, failure }) => {
      this.proof = keptBar(this.proof, binary, afterPreflight(binary, result));

      return failure;
    }, internal);

    this.proving = run;

    try {
      return await run;
    } finally {
      this.proving = null;
    }
  }
}
