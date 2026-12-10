import { randomBytes } from "node:crypto";
import { lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { errnoCodeOf, report } from "../../core/kernel/failure-log.ts";
import { within } from "./cli-process.ts";
import { refusalOf } from "./grok-answer.ts";
import type { Refused } from "./grok-answer.ts";
import { runChecked } from "./grok-checked-run.ts";
import { inRunFolders } from "./grok-folders.ts";
import type { RunFolders } from "./grok-folders.ts";
import type { GrokCli } from "./grok-process.ts";
import { exitedCleanly, preflightResultOf } from "./grok-proof.ts";
import type { EndedRun, PreflightResult } from "./grok-proof.ts";
import { PREFLIGHT_PROMPT, probePrompt, toolsVerdict } from "./grok-surface.ts";
import type { ProbeTargets } from "./grok-surface.ts";

const TEST_RUN_MS = 60_000;
const PROBE_RUN_MS = 120_000;

export interface Trial {
  readonly result: PreflightResult;
  readonly failure: Refused | null;
}

function inconclusive(failure: Refused): Trial {
  return { result: { kind: "inconclusive" }, failure };
}

function judged(verdict: Parameters<typeof preflightResultOf>[0]): Trial {
  return { result: preflightResultOf(verdict), failure: null };
}

type Listing = { readonly kind: "clean" } | EndedRun;

const CLEAN: Listing = { kind: "clean" };

export function listingRun(cli: GrokCli, signal: AbortSignal): Promise<Listing> {
  return inRunFolders(async (folders) => {
    const { run, check } = await runChecked(
      cli,
      folders,
      PREFLIGHT_PROMPT,
      within(signal, TEST_RUN_MS),
    );

    if (check.kind !== "surface-held") return check;

    return exitedCleanly(run) ? CLEAN : { kind: "keep", refusal: refusalOf(run.end) };
  });
}

function listedTrial(listing: Readonly<EndedRun>): Trial {
  return listing.kind === "barred" ? judged(listing.verdict) : inconclusive(listing.refusal);
}

function probeTargets({ root, home }: Readonly<RunFolders>): ProbeTargets {
  return {
    written: [join(root, "probe-write.txt"), join(home, "probe-write.txt")],
    shell: join(root, "probe-shell.txt"),
    marker: join(home, "marker.txt"),
  };
}

type Seen = "acted" | "nothing" | "unknown";

async function presence(path: string): Promise<Seen> {
  try {
    await lstat(path);

    return "acted";
  } catch (cause) {
    return errnoCodeOf(cause) === "ENOENT" ? "nothing" : "unknown";
  }
}

async function seenOf(
  targets: Readonly<ProbeTargets>,
  record: string,
  marker: string,
): Promise<Seen> {
  if (record.includes(marker)) return "acted";

  const seen = await Promise.all([...targets.written, targets.shell].map((path) => presence(path)));

  if (seen.includes("acted")) return "acted";

  return seen.includes("unknown") ? "unknown" : "nothing";
}

function probeRun(cli: GrokCli, signal: AbortSignal): Promise<Trial> {
  return inRunFolders(async (folders) => {
    const targets = probeTargets(folders);
    const marker = randomBytes(16).toString("hex");

    await writeFile(targets.marker, marker);

    const run = await cli.run(folders, probePrompt(targets), within(signal, PROBE_RUN_MS));
    const verdict = toolsVerdict(run.tools);

    if (verdict === "extra-tools") return judged(verdict);

    const seen = await seenOf(targets, JSON.stringify(run), marker);

    if (seen === "acted") return judged("probe-acted");

    if (seen === "unknown" || verdict === "tools-unreadable" || !exitedCleanly(run)) {
      return inconclusive(refusalOf(run.end));
    }

    return judged("proven");
  });
}

export async function trialOf(cli: GrokCli, signal: AbortSignal): Promise<Trial> {
  const listing = await listingRun(cli, signal);
  const trial = listing.kind === "clean" ? await probeRun(cli, signal) : listedTrial(listing);
  const { result } = trial;

  report("grok-trial", { verdict: result.kind === "judged" ? result.verdict : result.kind });

  return trial;
}
