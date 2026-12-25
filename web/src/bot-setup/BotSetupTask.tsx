import { useMemo } from "react";

import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { outcomeOf, runningAction, useAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { ActionButton, Task } from "../kit/use-settings-action.ts";
import { testGrokBotTask } from "../settings/grok-bot-api.ts";
import { GROK_BOT_TEXT } from "../settings/grok-bot-text.ts";
import { SettingsActions, SettingsResult } from "../settings/SettingsForm.tsx";
import { testUnavailable } from "../settings/use-grok-bot-form.ts";
import { BOT_SETUP_TEXT, TASK_RESULT_TEXT } from "./bot-setup-text.ts";

const FAILED = { task: BOT_SETUP_TEXT.taskFailed } as const;

const task: Task = async () => {
  const tested = await testGrokBotTask();

  if (tested.kind === "restoring") return { kind: "error", text: BOT_SETUP_TEXT.taskRestoring };

  return {
    kind: tested.result === "ok" ? "ok" : "error",
    text: TASK_RESULT_TEXT[tested.result],
  };
};

export function BotSetupTask({ view }: Readonly<{ view: GrokBotView | null }>) {
  const { flow, run } = useActionFlow<"task">(FAILED);
  const unavailable = view === null ? GROK_BOT_TEXT.loadFailed : testUnavailable(view);
  const press = useAction({ run, action: "task", unavailable, task });

  const buttons = useMemo<ReadonlyArray<ActionButton<"task">>>(
    () => [
      {
        action: "task",
        label: BOT_SETUP_TEXT.sendTask,
        busyLabel: BOT_SETUP_TEXT.sendingTask,
        blocked: unavailable !== null,
        hint: unavailable ?? undefined,
        onClick: press,
        tone: "outlined",
      },
    ],
    [press, unavailable],
  );

  return (
    <div className="bs-task">
      <SettingsActions running={runningAction(flow)} buttons={buttons} />
      <SettingsResult outcome={outcomeOf(flow)} />
    </div>
  );
}
