import { useCallback, useMemo } from "react";

import { useFlow } from "../base/use-flow.ts";
import type { ButtonTone } from "./SwapButton.tsx";

export interface Outcome {
  readonly kind: "ok" | "error";
  readonly text: string;
}

type ActionFlow<Action extends string> =
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly action: Action }
  | { readonly kind: "done"; readonly action: Action; readonly outcome: Outcome };

type ActionEvent<Action extends string> =
  | { readonly kind: "begin"; readonly action: Action }
  | { readonly kind: "settle"; readonly outcome: Outcome | null }
  | { readonly kind: "refuse"; readonly action: Action; readonly text: string };

export type Task = () => Promise<Outcome | null>;

export type LostAnswer =
  | `Couldn’t confirm whether ${string}`
  | `Couldn’t verify ${string}`
  | `Couldn’t finish ${string} doesn’t know whether ${string}`
  | `${string} wasn’t confirmed. ${string}`;

export type Unavailable = string | null;

export type RunAction<Action extends string> = (
  action: Action,
  task: Task,
  unavailable?: Unavailable,
) => Promise<void>;

type Explained =
  | {
      readonly blocked: false;
      readonly hint?: undefined;
      readonly reasonId?: string | undefined;
    }
  | {
      readonly blocked: boolean;
      readonly hint: string | undefined;
      readonly reasonId?: string | undefined;
    }
  | {
      readonly blocked: boolean;
      readonly hint?: undefined;
      readonly reasonId: string | undefined;
    };

export type ActionButton<Action extends string> = Labels &
  Explained & {
    readonly action: Action;
    readonly onClick?: () => void;
    readonly tone?: ButtonTone;
    readonly tip?: string | undefined;
  };

function reduceFlow<Action extends string>(
  flow: ActionFlow<Action>,
  event: ActionEvent<Action>,
): ActionFlow<Action> {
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

export function outcomeOf<Action extends string>(flow: Readonly<ActionFlow<Action>>) {
  return flow.kind === "done" ? flow.outcome : null;
}

export function useActionFlow<Action extends string>(
  failedTexts: Readonly<Record<Action, LostAnswer>>,
) {
  const [flow, send] = useFlow<ActionFlow<Action>, ActionEvent<Action>>(reduceFlow, {
    kind: "idle",
  });

  const run: RunAction<Action> = useCallback(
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

export function useAction<Action extends string>({
  run,
  action,
  unavailable = null,
  task,
}: Readonly<{ run: RunAction<Action>; action: Action; unavailable?: Unavailable; task: Task }>) {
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
  readonly saveTone?: ButtonTone;
}

function shownButton(
  labels: Labels,
  reason: Unavailable,
  explainedBy: string | undefined,
): Explained & Labels {
  if (reason === null) return { ...labels, blocked: false };

  return explainedBy === undefined
    ? { ...labels, blocked: true, hint: reason }
    : { ...labels, blocked: true, reasonId: explainedBy };
}

interface FormSet<Check extends string, Extra extends string> extends Omit<
  ButtonSet<Check>,
  "press"
> {
  readonly failed: Readonly<Record<"save" | "remove" | Check | Extra, LostAnswer>>;
  readonly tasks: Readonly<Record<"save" | "remove" | Check, Task>>;
}

export function useActionButtons<Check extends string>({
  check,
  labels,
  unavailable,
  checkTip,
  explainedBy,
  press,
  saveTone = "main",
}: Readonly<ButtonSet<Check>>) {
  const { save: saveReason, remove: removeReason } = unavailable;
  const checkReason = unavailable[check];

  return useMemo<ReadonlyArray<ActionButton<"save" | "remove" | Check>>>(
    () => [
      {
        action: "save",
        ...shownButton(labels.save, saveReason, explainedBy),
        tone: saveTone,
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
      saveTone,
    ],
  );
}

export function useActionForm<Check extends string, Extra extends string = never>({
  failed,
  tasks,
  ...buttonSet
}: Readonly<FormSet<Check, Extra>>) {
  const { check, unavailable } = buttonSet;
  const { flow, run } = useActionFlow<"save" | "remove" | Check | Extra>(failed);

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
    run,
    submit,
    buttons,
    running: runningAction(flow),
    result: outcomeOf(flow),
    busy: flow.kind === "running",
  };
}
