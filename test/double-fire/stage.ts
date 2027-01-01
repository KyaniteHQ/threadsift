import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate as nextTurn } from "node:timers";

import { vi } from "vitest";

import { Run } from "./stage-run.ts";

const CALM_TURNS = 3;

const SILENT_TURNS = 40;

const PATIENCE_NS = 5_000_000_000n;

const DEADLOCK_NS = 60_000_000_000n;

type GateKind = "db" | "files" | "network" | "queue" | "ai";

export type FaultHow = "die-before" | "die-after" | "lose-answer" | "stall";

export interface Fault {
  readonly actor: string;
  readonly at: number;
  readonly how: FaultHow;
}

interface Call {
  readonly kind: GateKind;
  readonly label: string;
  readonly writes: boolean;
}

export interface Gate extends Call {
  readonly actor: Actor;
  readonly settle: (how: "run" | FaultHow) => Promise<void>;
}

export interface Actor {
  readonly name: string;
  readonly parked: Array<Gate>;
  steps: number;
  life: "running" | "held" | "ended" | "dead";
  resumed: boolean;
  sending: boolean;
}

export type Ending<Value> =
  | { readonly kind: "value"; readonly value: Value }
  | { readonly kind: "error"; readonly error: unknown }
  | { readonly kind: "dead" };

export interface StepSeen extends Call {
  readonly actor: string;
  readonly step: number;
}

export type Pick = (ready: ReadonlyArray<{ readonly actor: string }>) => number;

export type Work<Value> = Readonly<Record<string, () => Promise<Value>>>;

export interface RunPlan<Value> {
  readonly pick?: Pick | undefined;
  readonly fault?: Fault | undefined;
  readonly whileStalled?: (() => Promise<void>) | undefined;
  readonly joinedBy?: Work<Value> | undefined;
}

function never<Value>(): Promise<Value> {
  return new Promise<Value>(() => {});
}

export class Stage {
  readonly trace: Array<string> = [];
  onStep: (step: StepSeen) => Promise<void> = () => Promise.resolve();
  readonly acting = new AsyncLocalStorage<Actor>();
  private busy = 0;
  private moved = false;

  async working<Value>(work: () => Promise<Value>): Promise<Value> {
    this.busy += 1;

    try {
      return await work();
    } finally {
      this.busy -= 1;
      this.moved = true;
    }
  }

  move(): void {
    this.moved = true;
  }

  call<Value>(call: Call, effect: () => Promise<Value>, lost: () => Error): Promise<Value> {
    const actor = this.acting.getStore();

    if (actor === undefined || (actor.sending && call.kind === "files")) return effect();

    if (actor.life === "dead") return never<Value>();

    const answer = Promise.withResolvers<Value>();
    const settle: Gate["settle"] = async (how) => {
      if (how === "die-before") return;

      const done = this.working(effect);

      await done.catch(() => null);

      if (how === "die-after") return;

      if (how === "lose-answer") answer.reject(lost());
      else answer.resolve(done);
    };

    actor.parked.push({ ...call, actor, settle });
    this.moved = true;

    return answer.promise;
  }

  async calm(actors: ReadonlyArray<Actor>): Promise<void> {
    const from = process.hrtime.bigint();
    let calm = 0;

    for (;;) {
      await new Promise<void>((resolve) => {
        nextTurn(resolve);
      });

      calm = this.busy > 0 || this.moved ? 0 : calm + 1;
      this.moved = false;

      const waited = process.hrtime.bigint() - from;
      const settled = actors.every(({ life, parked }) => life !== "running" || parked.length > 0);

      if (waited > DEADLOCK_NS) {
        throw new Error(`a call never ends: ${this.trace.slice(-3).join(" | ")}`);
      }

      if (settled && calm >= CALM_TURNS) return;

      if (calm >= SILENT_TURNS && (vi.getTimerCount() > 0 || waited > PATIENCE_NS)) return;
    }
  }

  run<Value>(
    work: Work<Value>,
    plan: RunPlan<Value> = {},
  ): Promise<ReadonlyMap<string, Ending<Value>>> {
    return new Run(this, work, plan).played();
  }

  async perform(gate: Gate, how: "run" | FaultHow): Promise<void> {
    const { actor, kind, label, writes } = gate;
    const step = { actor: actor.name, step: actor.steps, kind, label, writes };

    this.trace.push(
      `${actor.name}#${String(actor.steps)}${how === "run" ? "" : ` ${how}`} ${label}`,
    );

    if (how === "die-before" || how === "die-after") actor.life = "dead";

    actor.sending = kind === "network";
    await gate.settle(how);
    actor.sending = false;

    if (how !== "die-before") await this.onStep(step);
  }
}

export interface Random {
  readonly below: (limit: number) => number;
  readonly chance: (share: number) => boolean;
}

export function randomFrom(seed: number): Random {
  let state = (seed ^ 0x9e_37_79_b9) >>> 0;
  const next = () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);

    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };

  return { below: (limit) => Math.floor(next() * limit), chance: (share) => next() < share };
}

const ORDERS = ["in turn", "any", "long runs"] as const;

export function pickFrom(random: Random): Pick {
  const order = ORDERS[random.below(ORDERS.length)] ?? "any";
  let last = "";

  return (ready) => {
    const places = [...ready.keys()];
    const same = places.filter((at) => ready[at]?.actor === last);
    const others = places.filter((at) => ready[at]?.actor !== last);
    const from =
      order === "any" || others.length === 0 || same.length === 0
        ? places
        : (order === "in turn") === random.chance(0.1)
          ? same
          : others;
    const at = from[random.below(from.length)] ?? 0;

    last = ready[at]?.actor ?? "";

    return at;
  };
}
