import { afterAll, beforeAll, beforeEach, it, vi } from "vitest";
import { z } from "zod";

import { watchCrypto } from "./gates.ts";
import { everyMode, judged, modesFrom } from "./judge.ts";
import { modeName } from "./modes.ts";
import type { Mode } from "./modes.ts";
import { started } from "./play.ts";
import type { Scenario } from "./scenario.ts";
import { stopRuntimes } from "./world.ts";

const Settings = z.object({
  FIRE_TARGET: z.enum(["container", "cloudflare"]).default("container"),
  FIRE_SEED: z.coerce.number().default(1),
  FIRE_SEEDS: z.coerce.number().optional(),
  FIRE_ONLY: z.string().default(""),
  FIRE_MODE: z.string().optional(),
  FIRE_SHARD: z
    .string()
    .regex(/^\d+\/\d+$/u)
    .default("0/1"),
});

const settings = Settings.parse(process.env);

export const target = settings.FIRE_TARGET;

export const seed = settings.FIRE_SEED;

export const isDeep = settings.FIRE_SEEDS !== undefined || settings.FIRE_ONLY !== "";

const DEEP_LIMIT_MS = 3_600_000;

const seedsUpTo = (count: number) => Array.from({ length: count }, (_, at) => at + 1);

async function modesOf(scenario: Scenario): Promise<ReadonlyArray<Mode>> {
  const { FIRE_MODE: wanted, FIRE_SEEDS: seeds } = settings;

  if (wanted !== undefined) {
    const last = Number(wanted.split(" ").at(-1));
    const all = await everyMode(target, scenario, [...seedsUpTo(8), ...(last > 8 ? [last] : [])]);

    return all.filter((mode) => modeName(mode) === wanted);
  }

  return seeds === undefined
    ? modesFrom(target, scenario, seed)
    : everyMode(target, scenario, seedsUpTo(seeds));
}

function isChosen({ name, only }: Scenario, at: number): boolean {
  const [shard, of] = settings.FIRE_SHARD.split("/").map(Number);

  return (
    at % (of ?? 1) === shard &&
    (only === undefined || only === target) &&
    new RegExp(settings.FIRE_ONLY, "u").test(name)
  );
}

const NO_UNDO = () => {};

export function onTheStage(): void {
  let undo = NO_UNDO;

  beforeAll(() => {
    undo = watchCrypto();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] });
  });

  beforeEach(() => {
    for (const method of ["error", "warn", "log"] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });

  afterAll(async () => {
    undo();
    vi.useRealTimers();
    await stopRuntimes();
  });
}

async function wrongIn(scenario: Scenario, file: string): Promise<ReadonlyArray<string>> {
  const wrong: Array<string> = [];

  for (const mode of await modesOf(scenario)) {
    const found = await judged(target, scenario, mode);

    if (found.length > 0) {
      const only = `^${scenario.name.replaceAll("+", String.raw`\+`)}$`;

      wrong.push(
        `FIRE_TARGET=${target} FIRE_ONLY='${only}' FIRE_MODE='${modeName(mode)}' pnpm test ${file}`,
        ...found,
      );
    }
  }

  return wrong;
}

export function fireAll(scenarios: ReadonlyArray<Scenario>, file: string): void {
  for (const scenario of scenarios.filter((each, at) => isChosen(each, at))) {
    it(
      `fires twice and survives a fault: ${scenario.name}`,
      async ({ skip }) => {
        if (scenario.isCrossed === true) {
          const refusal = await started(scenario).then(() => null, String);

          if (refusal !== null) skip(`the two cannot stand side by side: ${refusal}`);
        }

        const wrong = await wrongIn(scenario, file);

        if (wrong.length > 0) throw new Error(wrong.join("\n"));
      },
      isDeep ? DEEP_LIMIT_MS : undefined,
    );
  }
}
