import { HOUR_MS } from "../../src/core/contract/time-units.ts";
import { baseOf } from "./bases.ts";
import { endStateOf, watchMoves } from "./end-state.ts";
import type { EndState } from "./end-state.ts";
import type { Start } from "./facts.ts";
import type { Mode } from "./modes.ts";
import type { Scenario } from "./scenario.ts";
import { pickFrom, randomFrom } from "./stage.ts";
import type { Ending, Fault, Pick, StepSeen } from "./stage.ts";
import { World } from "./world.ts";
import type { Answer, Target } from "./world.ts";

export interface Played extends EndState {
  readonly answers: ReadonlyMap<string, string>;
  readonly trace: ReadonlyArray<string>;
  readonly steps: ReadonlyArray<StepSeen>;
}

interface Extra {
  readonly pick?: Pick;
  readonly fault?: Fault;
  readonly whileStalled?: () => Promise<void>;
  readonly joinedBy?: Readonly<Record<string, () => Promise<Answer | null>>>;
}

function shown(ending: Ending<Answer | null>): string {
  switch (ending.kind) {
    case "dead":
      return "dead";
    case "error":
      return `threw ${String(ending.error)}`;
    case "value":
      return ending.value === null
        ? "ok"
        : `${String(ending.value.status)} ${ending.value.status < 300 ? "" : ending.value.body.slice(0, 200)}`;
    default:
      return ending satisfies never;
  }
}

class Play {
  readonly answers = new Map<string, string>();
  readonly bodies: Array<string> = [];
  private readonly world: World;
  private readonly fire: () => Promise<Answer | null>;
  private readonly other: () => Promise<Answer | null>;

  constructor(world: World, scenario: Scenario, { facts, others }: Start) {
    this.world = world;
    this.fire = () => scenario.fire(world, facts);
    this.other = () =>
      scenario.other?.(world, others) ?? Promise.reject(new Error("no other call is named"));
  }

  private async run(
    work: Readonly<Record<string, () => Promise<Answer | null>>>,
    extra: Extra = {},
  ): Promise<void> {
    for (const [name, ending] of await this.world.stage.run(work, extra)) {
      this.answers.set(name, shown(ending));
      if (ending.kind === "value") this.bodies.push(ending.value?.body ?? "");
    }
  }

  private second(): Promise<void> {
    return this.run({ b: this.fire });
  }

  private async stalled(at: number, whileStalled: () => Promise<void>): Promise<void> {
    await this.run({ a: this.fire }, { fault: { actor: "a", at, how: "stall" }, whileStalled });
  }

  private async faulted({ how, at }: Extract<Mode, { kind: "fault" }>): Promise<void> {
    const { world } = this;

    if (how === "stall") {
      await this.stalled(at, async () => {
        world.pass(HOUR_MS / 2);
        await this.second();
        await world.drain(HOUR_MS / 2);
      });
    } else {
      await this.run({ a: this.fire }, { fault: { actor: "a", at, how } });
      if (how !== "lose-answer") await world.restarted();
      await this.second();
    }
  }

  private async inOrder({ first, gap }: Extract<Mode, { kind: "in-order" }>): Promise<void> {
    const works = [{ a: this.fire }, { b: this.other }];
    const [one = {}, two = {}] = first === "fire" ? works : works.toReversed();

    await this.run(one);
    if (gap === "an-hour") await this.world.drain(HOUR_MS);
    await this.run(two);
  }

  private async overlapped({ at, seed }: Extract<Mode, { kind: "overlap" }>): Promise<void> {
    await this.run(
      { a: this.fire },
      {
        pick: pickFrom(randomFrom(seed)),
        fault: { actor: "a", at, how: "stall" },
        whileStalled: () => {
          this.world.pass(HOUR_MS / 2);

          return Promise.resolve();
        },
        joinedBy: { b: this.fire },
      },
    );
  }

  async as(mode: Mode): Promise<void> {
    const { fire, other, world } = this;

    switch (mode.kind) {
      case "none":
        return;
      case "once":
        return this.run({ a: fire });
      case "other-only":
        return this.run({ b: other });
      case "again":
        await this.run({ a: fire });

        return this.second();
      case "late":
        await this.run({ a: fire });
        await world.drain(HOUR_MS);

        return this.second();
      case "twice":
        return this.run({ a: fire, b: fire }, { pick: pickFrom(randomFrom(mode.seed)) });
      case "other":
        return this.run({ a: fire, b: other }, { pick: pickFrom(randomFrom(mode.seed)) });
      case "storm":
        await this.run({ a: fire });
        world.stormFrom(randomFrom(mode.seed));

        return;
      case "overlap":
        return this.overlapped(mode);
      case "fault":
        return this.faulted(mode);
      case "crash":
        await this.run({ a: fire }, { fault: { actor: "a", at: mode.at, how: "die-after" } });

        return world.restarted();
      case "between":
        return this.stalled(mode.at, () => this.run({ b: other }));
      case "overtaken":
        return this.stalled(mode.at, async () => {
          await this.run({ b: other });
          await world.drain(HOUR_MS);
        });
      case "in-order":
        return this.inOrder(mode);
      default:
        return mode satisfies never;
    }
  }
}

const drainOf = ({ drainMs, base }: Scenario): number =>
  drainMs ?? (base === "x" ? 42 : 27) * HOUR_MS;

export async function play(
  target: Target,
  scenario: Scenario,
  start: Start,
  mode: Mode,
): Promise<Played> {
  const world = await World.start(target, start.snapshot, scenario);

  try {
    world.tells = scenario.tells ?? [];
    scenario.outside?.(world);

    const illegal = await watchMoves(world);
    const watched = world.stage.onStep;
    const steps: Array<StepSeen> = [];
    const played = new Play(world, scenario, start);

    world.stage.onStep = async (step) => {
      steps.push(step);
      await watched(step);
    };
    await played.as(mode);
    world.stage.onStep = watched;

    const trace = [...world.stage.trace];

    await world.drain(drainOf(scenario));

    const end = await endStateOf(world);
    const { says } = scenario;
    const checked = mode.kind === "none" ? [] : ((await scenario.check?.(world)) ?? []);

    return {
      ...end,
      told: [
        ...end.told,
        ...(says !== undefined && played.bodies.some((body) => says.answer.test(body))
          ? [says.why]
          : []),
      ],
      problems: [...illegal, ...end.problems, ...checked],
      answers: played.answers,
      trace,
      steps,
    };
  } finally {
    world.close();
  }
}

const starts = new Map<Scenario, Promise<Start>>();

async function startedNow(scenario: Scenario): Promise<Start> {
  const base = await baseOf(scenario.base);

  if (scenario.arrange === undefined && scenario.arrangeOther === undefined) return base;

  const world = await World.start("container", base.snapshot, scenario);

  try {
    const facts = { ...base.facts, ...(await scenario.arrange?.(world, base.facts)) };
    const others = { ...facts, ...(await scenario.arrangeOther?.(world, base.facts)) };

    return { snapshot: await world.snapshot(), facts, others };
  } finally {
    world.close();
  }
}

export function started(scenario: Scenario): Promise<Start> {
  const start = starts.get(scenario) ?? startedNow(scenario);

  starts.set(scenario, start);

  return start;
}
