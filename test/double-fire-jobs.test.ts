import { expect, it } from "vitest";

import { JOB_KINDS } from "../src/core/contract/job-contract.ts";
import { fireAll, onTheStage } from "./double-fire/firing.ts";
import { JOBS } from "./double-fire/jobs.ts";
import { judged, onceOf } from "./double-fire/judge.ts";
import { play, started } from "./double-fire/play.ts";
import type { Scenario } from "./double-fire/scenario.ts";

onTheStage();

function scenarioNamed(wanted: string): Scenario {
  const found = JOBS.find(({ name }) => name === wanted);

  if (found === undefined) throw new Error(`no scenario is named ${wanted}`);

  return found;
}

it("has a scenario for every kind of job", () => {
  const covered = new Set(JOBS.map(({ covers }) => covers));

  expect(JOB_KINDS.filter((kind) => !covered.has(`job ${kind}`))).toEqual([]);
});

it("plays the same seed in the same order with the same end", async () => {
  const scenario = scenarioNamed("a busy library");
  const start = await started(scenario);
  const first = await play("container", scenario, start, { kind: "storm", seed: 7 });
  const second = await play("container", scenario, start, { kind: "storm", seed: 7 });

  expect(second.trace).toEqual(first.trace);
  expect(second.form).toEqual(first.form);
});

it("keeps a made picture that another tick cleans beside while its row is not written yet", async () => {
  const scenario = scenarioNamed("tick with a picture");
  const { steps } = await onceOf("container", scenario);
  const stored = steps.findIndex(({ label }) => label.startsWith("put items/"));

  expect(stored).toBeGreaterThan(0);
  expect(
    await judged("container", scenario, { kind: "fault", how: "stall", at: stored + 2 }),
  ).toEqual([]);
});

it("keeps a made picture while another tick still deletes the file of the run that was cut off", async () => {
  const scenario = scenarioNamed("tick with a picture after a run that was cut off");
  const { steps } = await onceOf("container", scenario);
  const deleted = steps.findIndex(({ label }) => label.startsWith("delete items/"));

  expect(deleted).toBeGreaterThan(0);
  expect(
    await judged("container", scenario, { kind: "fault", how: "stall", at: deleted + 1 }),
  ).toEqual([]);
});

fireAll(JOBS, "test/double-fire-jobs.test.ts");
