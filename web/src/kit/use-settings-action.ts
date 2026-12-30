import { useCallback, useMemo } from "react";

import { useFlow } from "../base/use-flow.ts";
import type { ButtonTone } from "./SwapButton.tsx";

export interface Outcome {
  readonly kind: "ok" | "error";
  readonly text: string;
}

type ActionFlow<Action extends string, Done extends Outcome = Outcome> =
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly action: Action }
  | { readonly kind: "done"; readonly action: Action; readonly outcome: Outcome | Done };

type ActionEvent<Action extends string, Done extends Outcome> =
  | { readonly kind: "begin"; readonly action: Action }
  | { readonly kind: "settle"; readonly outcome: Outcome | Done | null }
  | { readonly kind: "refuse"; readonly action: Action; readonly text: string };

export type Task<Done extends Outcome = Outcome> = () => Promise<Done | null>;

type Unavailable = string | null;

export type RunAction<Action extends string, Done extends Outcome = Outcome> = (
  action: Action,
  task: Task<Done>,
  unavailable?: Unavailable,
) => Promise<void>;

export interface ActionButton<Action extends string> extends Labels {
  readonly action: Action;
  readonly blocked: boolean;
  readonly hint?: string | undefined;
  readonly reasonId?: string | undefined;
  readonly onClick?: () => void;
  readonly tone?: ButtonTone;
  readonly tip?: string | undefined;
}

function reduceFlow<Action extends string, Done extends Outcome>(
  flow: ActionFlow<Action, Done>,
  event: ActionEvent<Action, Done>,
): ActionFlow<Action, Done> {
  switch (event.kind) {
    case "begin":
      return flow.kind === "running" ? flow : { kind: "running", action: event.action };
    case "settle":
      if (flow.kind !== "running") return flow;

      return event.outcome === null
        ? { kind: "idle" }
        : { kind: "done", action: flow.action, outcome: event.outcome };
    case "refuse":
      return flow.kind === "running"
        ? flow
        : { kind: "done", action: event.action, outcome: { kind: "error", text: event.text } };
    default:
      return event satisfies never;
  }
}

export function runningAction<Action extends string>(flow: Readonly<ActionFlow<Action>>) {
  return flow.kind === "running" ? flow.action : null;
}

export function outcomeOf<Action extends string, Done extends Outcome>(
  flow: Readonly<ActionFlow<Action, Done>>,
) {
  return flow.kind === "done" ? flow.outcome : null;
}

export function useActionFlow<Action extends string, Done extends Outcome = Outcome>(
  failedTexts: Readonly<Record<Action, string>>,
) {
  const [flow, send] = useFlow<ActionFlow<Action, Done>, ActionEvent<Action, Done>>(reduceFlow, {
    kind: "idle",
  });

  const run: RunAction<Action, Done> = useCallback(
    async (action, task, unavailable = null) => {
      if (unavailable !== null) {
        send({ kind: "refuse", action, text: unavailable });

        return;
      }

      if (!send({ kind: "begin", action })) return;

      try {
        send({ kind: "settle", outcome: await task() });
      } catch {
        send({ kind: "settle", outcome: { kind: "error", text: failedTexts[action] } });
      }
    },
    [failedTexts, send],
  );

  return { flow, run };
}

export function useAction<Action extends string, Done extends Outcome>({
  run,
  action,
  unavailable = null,
  task,
}: Readonly<{
  run: RunAction<Action, Done>;
  action: Action;
  unavailable?: Unavailable;
  task: Task<Done>;
}>) {
  return useCallback(() => {
    void run(action, task, unavailable);
  }, [action, unavailable, run, task]);
}

interface Labels {
  readonly label: string;
  readonly busyLabel: string;
}

interface ButtonSet<Check extends string> {
  readonly check: Check;
  readonly labels: Readonly<Record<"save" | "remove" | Check, Labels>>;
  readonly unavailable: Readonly<Record<"save" | "remove" | Check, Unavailable>>;
  readonly checkTip?: string;
  readonly explainedBy?: string | undefined;
  readonly press: { readonly check: () => void; readonly remove: () => void };
}

function shownButton(labels: Labels, reason: Unavailable, explainedBy: string | undefined) {
  if (reason === null) return { ...labels, blocked: false };

  return {
    ...labels,
    blocked: true,
    ...(explainedBy === undefined ? { hint: reason } : { reasonId: explainedBy }),
  };
}

interface FormSet<Check extends string> extends Omit<ButtonSet<Check>, "press"> {
  readonly failed: Readonly<Record<"save" | "remove" | Check, string>>;
  readonly tasks: Readonly<Record<"save" | "remove" | Check, Task>>;
}

export function useActionButtons<Check extends string>({
  check,
  labels,
  unavailable,
  checkTip,
  explainedBy,
  press,
}: Readonly<ButtonSet<Check>>) {
  const { save: saveReason, remove: removeReason } = unavailable;
  const checkReason = unavailable[check];

  return useMemo<ReadonlyArray<ActionButton<"save" | "remove" | Check>>>(
    () => [
      {
        action: "save",
        ...shownButton(labels.save, saveReason, explainedBy),
        tone: "main",
      },
      {
        action: check,
        ...shownButton(labels[check], checkReason, explainedBy),
        onClick: press.check,
        tone: "quiet",
        tip: checkTip,
      },
      {
        action: "remove",
        ...shownButton(labels.remove, removeReason, explainedBy),
        onClick: press.remove,
        tone: "quiet",
      },
    ],
    [
      check,
      labels,
      saveReason,
      checkReason,
      checkTip,
      removeReason,
      explainedBy,
      press.check,
      press.remove,
    ],
  );
}

export function useActionForm<Check extends string>({
  failed,
  tasks,
  ...buttonSet
}: Readonly<FormSet<Check>>) {
  const { check, unavailable } = buttonSet;
  const { flow, run } = useActionFlow<"save" | "remove" | Check>(failed);

  const submit = useAction({
    run,
    action: "save",
    unavailable: unavailable.save,
    task: tasks.save,
  });

  const checkNow = useAction({
    run,
    action: check,
    unavailable: unavailable[check],
    task: tasks[check],
  });

  const removeNow = useAction({
    run,
    action: "remove",
    unavailable: unavailable.remove,
    task: tasks.remove,
  });

  const buttons = useActionButtons({
    ...buttonSet,
    press: { check: checkNow, remove: removeNow },
  });

  return {
    submit,
    buttons,
    running: runningAction(flow),
    result: outcomeOf(flow),
    busy: flow.kind === "running",
  };
}
