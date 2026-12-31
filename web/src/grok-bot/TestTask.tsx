import { useMemo } from "react";

import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { SettingsActions, SettingsResult } from "../kit/SettingsForm.tsx";
import { outcomeOf, runningAction, useAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { ActionButton, Task } from "../kit/use-settings-action.ts";
import { BOT_STEPS, TASK_RESULT_TEXT } from "./bot-steps-text.ts";
import { testGrokBotTask } from "./grok-bot-api.ts";
import { KEY_REASONS } from "./grok-bot-text.ts";

const FAILED = { task: BOT_STEPS.taskFailed } as const;

const task: Task = async () => {
  const tested = await testGrokBotTask();

  if (tested.kind === "restoring") return { kind: "error", text: BOT_STEPS.taskRestoring };

  return {
    kind: tested.result === "ok" ? "ok" : "error",
    text: TASK_RESULT_TEXT[tested.result],
  };
};

export function TestTask({ view }: Readonly<{ view: GrokBotView }>) {
  const { flow, run } = useActionFlow<"task">(FAILED);
  const reason = KEY_REASONS[view.key];
  const press = useAction({ run, action: "task", unavailable: reason, task });

  const buttons = useMemo<ReadonlyArray<ActionButton<"task">>>(
    () => [
      {
        action: "task",
        label: BOT_STEPS.sendTask,
        busyLabel: BOT_STEPS.sendingTask,
        blocked: reason !== null,
        reason: reason ?? undefined,
        onClick: press,
        tone: "plain",
      },
    ],
    [press, reason],
  );

  return (
    <>
      <SettingsActions running={runningAction(flow)} buttons={buttons} />
      <SettingsResult outcome={outcomeOf(flow)} />
    </>
  );
}
