import { vi } from "vitest";

import type { Actor, Ending, Gate, Pick, RunPlan, Stage, Work } from "./stage.ts";

const MOST_WAITS = 5000;

const firstComes: Pick = () => 0;

export class Run<Value> {
  private readonly stage: Stage;
  private readonly plan: RunPlan<Value>;
  private readonly actors: Array<Actor> = [];
  private readonly endings = new Map<string, Ending<Value>>();
  private stalled: Gate | null = null;

  constructor(stage: Stage, work: Work<Value>, plan: RunPlan<Value>) {
    this.stage = stage;
    this.plan = plan;
    this.begin(work);
  }

  private begin(work: Work<Value>): void {
    for (const [name, start] of Object.entries(work)) {
      const actor: Actor = {
        name,
        parked: [],
        steps: 0,
        life: "running",
        resumed: false,
        sending: false,
      };

      this.actors.push(actor);
      this.stage.acting.run(actor, () => {
        void this.acted(actor, start);
      });
    }
  }

  private async acted(actor: Actor, start: () => Promise<Value>): Promise<void> {
    let ending: Ending<Value>;

    try {
      ending = { kind: "value", value: await start() };
    } catch (error) {
      ending = { kind: "error", error };
    }

    if (actor.life !== "dead") {
      actor.life = "ended";
      this.endings.set(actor.name, ending);
    }

    this.stage.move();
  }

  private async resume(held: Gate): Promise<void> {
    const { joinedBy, whileStalled } = this.plan;

    this.stalled = null;
    await whileStalled?.();
    held.actor.life = "running";

    if (joinedBy === undefined) {
      await this.stage.perform(held, "run");
    } else {
      this.begin(joinedBy);
      held.actor.steps -= 1;
      held.actor.parked.unshift(held);
      held.actor.resumed = true;
    }
  }

  private needsStalled({ actor, kind }: Gate): boolean {
    return actor.life === "held" && kind === "network" && this.stalled?.kind === "files";
  }

  private next(ready: ReadonlyArray<Gate>): Gate {
    const { pick = firstComes } = this.plan;
    const gate =
      ready[ready.length === 1 ? 0 : pick(ready.map(({ actor: { name } }) => ({ actor: name })))];

    if (gate === undefined) throw new Error("the pick names no waiting call");

    const body = gate.actor.parked.find(({ kind }) => kind === "files");

    return gate.kind === "network" && body !== undefined ? body : gate;
  }

  private async step(gate: Gate): Promise<void> {
    const { actor } = gate;
    const { fault } = this.plan;

    actor.parked.splice(actor.parked.indexOf(gate), 1);
    actor.steps += 1;

    const how =
      fault !== undefined &&
      !actor.resumed &&
      fault.actor === actor.name &&
      fault.at === actor.steps
        ? fault.how
        : "run";

    if (how === "stall") {
      this.stage.trace.push(`${actor.name}#${String(actor.steps)} stall ${gate.label}`);
      this.stalled = gate;
      actor.life = "held";
    } else {
      await this.stage.perform(gate, how);
    }
  }

  async played(): Promise<ReadonlyMap<string, Ending<Value>>> {
    for (let waits = 0; waits < MOST_WAITS;) {
      await this.stage.calm(this.actors);

      const live = this.actors.filter(({ life }) => life !== "dead");
      const ready = live.flatMap(({ parked }) => parked).filter((gate) => !this.needsStalled(gate));

      if (ready.length > 0) {
        await this.step(this.next(ready));
      } else if (live.every(({ life }) => life !== "running")) {
        if (this.stalled === null) return this.ended();
        await this.resume(this.stalled);
      } else {
        if (vi.getTimerCount() === 0) {
          throw new Error(`nothing moves after ${this.stage.trace.slice(-8).join(" | ")}`);
        }

        waits += 1;
        await vi.advanceTimersToNextTimerAsync();
      }
    }

    throw new Error("the actors only wait");
  }

  private ended(): ReadonlyMap<string, Ending<Value>> {
    return new Map(
      this.actors.map(({ name }) => [name, this.endings.get(name) ?? { kind: "dead" }]),
    );
  }
}
