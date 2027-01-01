import { difference } from "./end-state.ts";
import type { EndState } from "./end-state.ts";
import { modeName } from "./modes.ts";
import type { Mode } from "./modes.ts";
import { play, started } from "./play.ts";
import type { Played } from "./play.ts";
import type { Scenario } from "./scenario.ts";
import { randomFrom } from "./stage.ts";
import type { FaultHow, StepSeen } from "./stage.ts";
import type { Loose, Target } from "./world.ts";

const REFUSED = /^(?:4\d\d|503 .*"restoring"|dead)/u;

const DONE = /^(?:[23]\d\d |ok$)/u;

const FAILED = /^(?:5\d\d|threw)/u;

const HOWS: ReadonlyArray<FaultHow> = ["die-before", "die-after", "lose-answer", "stall"];

const PAIRED = new Set<Mode["kind"]>(["in-order", "other", "overtaken", "between", "other-only"]);

const IN_ORDER: ReadonlyArray<Mode> = [
  { kind: "in-order", first: "fire", gap: "now" },
  { kind: "in-order", first: "other", gap: "now" },
];

const AN_HOUR_APART: ReadonlyArray<Mode> = [
  { kind: "in-order", first: "fire", gap: "an-hour" },
  { kind: "in-order", first: "other", gap: "an-hour" },
];

const plays = new Map<string, Promise<Played>>();

function reference(target: Target, scenario: Scenario, mode: Mode): Promise<Played> {
  const name = [target, scenario.name, modeName(mode)].join("/");
  const played =
    plays.get(name) ?? started(scenario).then((start) => play(target, scenario, start, mode));

  plays.set(name, played);

  return played;
}

export function onceOf(target: Target, scenario: Scenario): Promise<Played> {
  return reference(target, scenario, { kind: "once" });
}

const isRefused = (answer: string | undefined) => answer !== undefined && REFUSED.test(answer);

function allowedModes(scenario: Scenario, mode: Mode, { answers }: Played): ReadonlyArray<Mode> {
  if (PAIRED.has(mode.kind)) {
    return [
      ...IN_ORDER,
      ...(mode.kind === "overtaken" ? AN_HOUR_APART : []),
      ...(isRefused(answers.get("b")) ? [{ kind: "once" } as const] : []),
      ...(isRefused(answers.get("a")) ? [{ kind: "other-only" } as const] : []),
    ];
  }

  if (mode.kind === "none") return [mode];

  const repeats = mode.kind !== "once" && mode.kind !== "crash" && mode.kind !== "storm";
  const isAgain = repeats && scenario.again !== undefined;
  const isLate = isAgain || (repeats && scenario.later !== undefined && mode.kind !== "twice");
  const allRefused = answers.size > 0 && [...answers.values()].every((answer) => isRefused(answer));

  return [
    { kind: "once" },
    ...(isAgain ? [{ kind: "again" } as const] : []),
    ...(isLate ? [{ kind: "late" } as const] : []),
    ...(mode.kind === "crash" || allRefused ? [{ kind: "none" } as const] : []),
  ];
}

function toleratedBy(scenario: Scenario, mode: Mode, { told }: EndState): ReadonlyArray<Loose> {
  const { loose = [], partial } = scenario;

  return [
    ...loose,
    ...(mode.kind === "crash" && partial !== undefined ? [partial] : []),
    ...(mode.kind === "twice" || mode.kind === "late" ? [] : told),
  ];
}

function differenceFrom(
  scenario: Scenario,
  mode: Mode,
  seen: EndState,
  allowed: ReadonlyArray<EndState>,
): ReadonlyArray<string> {
  const isPaired = PAIRED.has(mode.kind);
  const loose = toleratedBy(scenario, mode, seen);
  const free = [
    ...(scenario.free ?? []),
    ...(isPaired ? ["related_items"] : []),
    ...(isPaired && scenario.mixes !== undefined ? ["imports"] : []),
  ];
  const [nearest = []] = allowed
    .map(({ form }) =>
      difference(seen.form, form).filter(
        (line) =>
          !free.some((table) => line.slice(2).startsWith(`${table} `)) &&
          !loose.some(({ line: pattern }) => pattern.test(line)),
      ),
    )
    .toSorted((one, two) => one.length - two.length);

  return nearest;
}

function answerProblems(mode: Mode, { answers }: Played): ReadonlyArray<string> {
  const isHit = mode.kind === "fault" || mode.kind === "crash";

  return Array.from(answers).flatMap(([name, answer]) =>
    FAILED.test(answer) && !REFUSED.test(answer) && !(isHit && name === "a")
      ? [`failed answer ${name}: ${answer}`]
      : [],
  );
}

function firstOf(mode: Mode): "fire" | "other" | null {
  if (mode.kind === "once") return "fire";

  return mode.kind === "in-order" ? mode.first : null;
}

function refusedFirst(
  { isCrossed, refuses }: Scenario,
  mode: Mode,
  { answers }: Played,
): ReadonlyArray<string> {
  const first = firstOf(mode);

  if (first === null || isCrossed === true) return [];

  const answer = answers.get(first === "fire" ? "a" : "b") ?? "nothing";

  const isRefusal = refuses?.call === first;

  return isRefusal === isRefused(answer) && isRefusal !== DONE.test(answer)
    ? []
    : [`the ${first} call that comes first is answered with ${answer}`];
}

function sentProblems(
  mode: Mode,
  seen: EndState,
  allowed: ReadonlyArray<EndState>,
): ReadonlyArray<string> {
  const sent = seen.effects.toSorted().join("\n");

  return mode.kind !== "twice" ||
    allowed.some(({ effects }) => effects.toSorted().join("\n") === sent)
    ? []
    : [`sent ${sent} instead of ${allowed[0]?.effects.join("\n") ?? ""}`];
}

export async function judged(
  target: Target,
  scenario: Scenario,
  mode: Mode,
): Promise<ReadonlyArray<string>> {
  const seen =
    mode.kind === "once"
      ? await onceOf(target, scenario)
      : await play(target, scenario, await started(scenario), mode);
  const allowed: Array<Played> = [];

  for (const each of allowedModes(scenario, mode, seen)) {
    allowed.push(await reference(target, scenario, each));
  }

  const wrong = [
    ...seen.problems,
    ...answerProblems(mode, seen),
    ...refusedFirst(scenario, mode, seen),
    ...sentProblems(mode, seen, allowed),
    ...differenceFrom(scenario, mode, seen, allowed),
  ];

  return wrong.length === 0
    ? []
    : [
        ...wrong,
        `answers: ${JSON.stringify(Object.fromEntries(seen.answers))}`,
        ...seen.trace.slice(0, 120),
      ];
}

const isLosable = (target: Target, { kind }: StepSeen) =>
  target === "cloudflare" || kind === "network" || kind === "ai";

function faultsAt(target: Target, step: StepSeen, at: number): ReadonlyArray<Mode> {
  const changes = step.writes || step.kind !== "db";
  const hows = HOWS.filter((how) =>
    how === "lose-answer" ? isLosable(target, step) : how === "stall" || changes,
  );

  return [
    ...hows.map((how) => ({ kind: "fault", how, at }) as const),
    ...(changes ? [{ kind: "crash", at } as const] : []),
  ];
}

const isWork = ({ covers }: Scenario) => covers.startsWith("job") || covers === "tick";

export async function everyMode(
  target: Target,
  scenario: Scenario,
  seeds: ReadonlyArray<number>,
): Promise<ReadonlyArray<Mode>> {
  const seeded = (kind: "twice" | "storm" | "other"): ReadonlyArray<Mode> =>
    seeds.map((seed) => ({ kind, seed }));

  if (scenario.stormOnly !== undefined) return [{ kind: "once" }, ...seeded("storm")];

  const { steps } = await onceOf(target, scenario);
  const places = steps.map((_, index) => index + 1);
  const others: ReadonlyArray<Mode> =
    scenario.other === undefined
      ? []
      : [
          ...IN_ORDER,
          ...seeded("other"),
          ...places.flatMap((at) => [
            { kind: "between", at } as const,
            { kind: "overtaken", at } as const,
          ]),
        ];

  if (scenario.isPair === true) return others;

  return [
    { kind: "once" },
    { kind: "late" },
    ...seeded("twice"),
    ...seeded("storm"),
    ...others,
    ...(isWork(scenario)
      ? places.flatMap((at) =>
          seeds.slice(0, 2).map((seed) => ({ kind: "overlap", at, seed: seed + at * 10 }) as const),
        )
      : []),
    ...steps.flatMap((step, index) => faultsAt(target, step, index + 1)),
  ];
}

const isFault = ({ kind }: Mode) => kind !== "twice" && kind !== "storm" && kind !== "once";

export async function modesFrom(
  target: Target,
  scenario: Scenario,
  seed: number,
): Promise<ReadonlyArray<Mode>> {
  const all = await everyMode(target, scenario, [seed]);
  const random = randomFrom(seed);
  const faults = all.filter((mode) => isFault(mode));
  const picked = faults[random.below(faults.length)];

  return [...all.filter((mode) => !isFault(mode)), ...(picked === undefined ? [] : [picked])];
}
