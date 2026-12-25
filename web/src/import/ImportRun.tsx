import { useId } from "react";

import type { ImportList, Resume } from "../../../src/core/contract/import-list.ts";
import type { Outcome, Progress } from "../data/import-run.ts";
import {
  IMPORT,
  countLabel,
  failedLabel,
  progressLabel,
  readyLabel,
  resumePartialLabel,
  stoppedLabel,
  uncountedLabel,
} from "../data/import-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { HelpTip } from "../kit/HelpTip.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import type { Check } from "./use-import-list.ts";
import { NOT_STARTED } from "./use-import-run.ts";
import type { ImportRun, RunState } from "./use-import-run.ts";

const COMPLETE: Resume = { kind: "complete" };

interface Action {
  readonly label: string;
  readonly accent: boolean;
  readonly press: (() => void) | null;
  readonly help: string | null;
}

function startLabel(resume: Resume): string {
  if (resume.kind === "complete") return IMPORT.again;

  return resume.kind === "partial" ? IMPORT.resume : IMPORT.start;
}

function CountsList({ progress }: Readonly<{ progress: Progress }>) {
  const { counts } = progress;

  return (
    <ul role="list" className="imp-counts">
      <li>{countLabel(counts.added, "added")}</li>
      <li>{countLabel(counts.known, "known")}</li>
      <li>{countLabel(counts.refused, "refused")}</li>
    </ul>
  );
}

function Meter({ progress, total }: Readonly<{ progress: Progress; total: number }>) {
  return (
    <progress
      className="imp-bar"
      aria-label={IMPORT.progressLabel}
      max={total}
      value={progress.done}
    />
  );
}

function progressOf(run: RunState): Progress | null {
  if (run.phase === "running") return run.progress;

  return run.phase === "ended" && run.outcome.ending.kind !== "complete" ? run.outcome : null;
}

function alertOf(check: Check, run: RunState, list: Readonly<ImportList>): string | null {
  if (run.phase === "ended") {
    const { ending, done } = run.outcome;

    return ending.kind === "finished" || ending.kind === "complete" || ending.kind === "stopped"
      ? null
      : failedLabel(ending, done, list);
  }

  return run.phase === "idle" && check.status === "failed" ? IMPORT.checkFailed : null;
}

function resumeLine(resume: Resume, total: number): string | null {
  if (resume.kind === "complete") return IMPORT.resumeComplete;

  return resume.kind === "partial" ? resumePartialLabel(resume.done, total) : null;
}

function endedLine({ ending, done }: Readonly<Outcome>, total: number): string | null {
  if (ending.kind === "finished") return IMPORT.finished;

  if (ending.kind === "complete") return IMPORT.resumeComplete;

  return ending.kind === "stopped" ? stoppedLabel(done, total) : null;
}

function lineOf(check: Check, run: RunState, total: number): string | null {
  if (run.phase === "running") {
    if (run.stopping) return IMPORT.stoppingStatus;

    return run.waiting ? IMPORT.waiting : progressLabel(run.progress.done, total);
  }

  if (run.phase === "ended") return endedLine(run.outcome, total);

  return check.status === "ready" ? resumeLine(check.resume, total) : null;
}

function waitingAction(reason: string): Action {
  return { label: IMPORT.start, accent: true, press: null, help: reason };
}

interface ActionInputs {
  readonly check: Check;
  readonly run: RunState;
  readonly links: ReadonlyArray<string>;
  readonly runner: ImportRun;
  readonly retry: () => void;
  readonly reading: boolean;
  readonly composing: boolean;
}

function pendingAction({ check, run, runner, retry, reading }: Readonly<ActionInputs>) {
  if (run.phase === "running") {
    return run.stopping
      ? { label: IMPORT.stopping, accent: false, press: null, help: null }
      : { label: IMPORT.stop, accent: false, press: runner.stop, help: null };
  }

  if (reading) return waitingAction(IMPORT.reading);

  if (check.status === "failed") {
    return { label: IMPORT.retry, accent: true, press: retry, help: null };
  }

  return check.status === "none" ? waitingAction(IMPORT.startNeedsLinks) : null;
}

function readyAction(
  { run, links, runner }: Readonly<ActionInputs>,
  { name, resume }: Readonly<Extract<Check, { status: "ready" }>>,
): Action {
  if (run.phase === "ended") {
    const { ending, seen, counts, uncounted } = run.outcome;
    const again = ending.kind === "finished" || ending.kind === "complete";

    return {
      label: again ? IMPORT.again : IMPORT.resume,
      accent: true,
      press: () => {
        runner.start(
          links,
          name,
          again ? { ...NOT_STARTED, seen: COMPLETE } : { counts, uncounted, seen },
        );
      },
      help: null,
    };
  }

  return {
    label: startLabel(resume),
    accent: true,
    press: () => {
      runner.start(links, name, { ...NOT_STARTED, seen: resume });
    },
    help: readyLabel(links.length),
  };
}

function actionOf(inputs: Readonly<ActionInputs>): Action {
  const { check } = inputs;

  return (
    pendingAction(inputs) ??
    (check.status === "ready" ? readyAction(inputs, check) : waitingAction(IMPORT.checking))
  );
}

export function RunAction(props: Readonly<ActionInputs>) {
  const helpId = useId();
  const action = actionOf(props);
  const blocked = action.press === null && action.help !== null;
  const count = action.press === null ? null : action.help;

  return (
    <>
      <button
        type="button"
        className={action.accent ? "btn btn-acc" : "btn"}
        aria-disabled={action.press === null}
        aria-describedby={blocked ? helpId : undefined}
        onClick={props.composing ? undefined : (action.press ?? undefined)}
      >
        {action.label}
      </button>
      <p id={helpId} className="imp-help">
        {action.help}
      </p>
      <SettledAnnouncement text={count ?? ""} />
    </>
  );
}

export function RunStatus({
  check,
  run,
  list,
}: Readonly<{ check: Check; run: RunState; list: Readonly<ImportList> }>) {
  const total = list.links.length;
  const progress = progressOf(run);
  const alert = alertOf(check, run, list);
  const line = lineOf(check, run, total);

  return (
    <div className="imp-run" data-idle={progress === null && alert === null && line === null}>
      {progress === null ? null : <Meter progress={progress} total={total} />}
      <Alert text={alert} />
      <output className="imp-status">
        {line === null ? null : <p className="imp-progress">{line}</p>}
        {progress === null ? null : <CountsList progress={progress} />}
      </output>
      {progress === null ? null : <HelpTip name={IMPORT.countsName} text={IMPORT.countsNote} />}
      {progress === null || progress.uncounted === 0 ? null : (
        <p>{uncountedLabel(progress.uncounted)}</p>
      )}
    </div>
  );
}
