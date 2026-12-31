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
  readonly reason?: string | undefined;
  readonly reasonId?: string | undefined;
  readonly onClick?: () => void;
  readonly tone?: ButtonTone;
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
  readonly check: Check | null;
  readonly labels: Readonly<Record<"save" | "remove" | Check, Labels>>;
  readonly removable: boolean;
  readonly saveReason: string | null;
  readonly checkReason?: string | null;
  readonly problemId: string;
  readonly press: { readonly check: () => void; readonly remove: () => void };
}

export function useActionButtons<Check extends string>({
  check,
  labels,
  removable,
  saveReason,
  checkReason = null,
  problemId,
  press,
}: Readonly<ButtonSet<Check>>) {
  return useMemo(() => {
    const buttons: Array<ActionButton<"save" | "remove" | Check>> = [
      {
        action: "save",
        ...labels.save,
        blocked: saveReason !== null,
        reasonId: saveReason === null ? undefined : problemId,
        tone: "main",
      },
    ];

    if (check !== null) {
      buttons.push({
        action: check,
        ...labels[check],
        blocked: checkReason !== null,
        reason: checkReason ?? undefined,
        onClick: press.check,
        tone: "plain",
      });
    }

    if (removable) {
      buttons.push({
        action: "remove",
        ...labels.remove,
        blocked: false,
        onClick: press.remove,
        tone: "plain",
      });
    }

    return buttons;
  }, [check, removable, labels, saveReason, checkReason, problemId, press.check, press.remove]);
}

interface FormSet<Check extends string> extends Omit<ButtonSet<Check>, "press" | "checkReason"> {
  readonly failed: Readonly<Record<"save" | "remove" | Check, string>>;
  readonly tasks: Readonly<{ save: Task; remove: Task; check?: Task }>;
}

const NO_CHECK: Task = () => Promise.resolve(null);

export function useActionForm<Check extends string = never>({
  failed,
  tasks,
  ...buttonSet
}: Readonly<FormSet<Check>>) {
  const { check, saveReason } = buttonSet;
  const { flow, run } = useActionFlow<"save" | "remove" | Check>(failed);
  const submit = useAction({ run, action: "save", unavailable: saveReason, task: tasks.save });
  const checkNow = useAction({
    run,
    action: check ?? "save",
    task: tasks.check ?? NO_CHECK,
  });
  const removeNow = useAction({ run, action: "remove", task: tasks.remove });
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
