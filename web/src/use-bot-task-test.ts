import { useMemo } from "react";

import type { GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { BOT_SETUP_TEXT, TASK_RESULT_TEXT } from "./bot-setup-text.ts";
import { testGrokBotTask } from "./grok-bot-api.ts";
import {
  type ActionButton,
  type Task,
  outcomeOf,
  runningAction,
  useAction,
  useActionFlow,
} from "./use-settings-action.ts";

type Action = "task";

const FAILED = { task: BOT_SETUP_TEXT.taskFailed } as const satisfies Record<Action, string>;

const task: Task = async () => {
  const tested = await testGrokBotTask();

  if (tested.kind === "restoring") return { kind: "error", text: BOT_SETUP_TEXT.taskRestoring };

  return {
    kind: tested.result === "ok" ? "ok" : "error",
    text: TASK_RESULT_TEXT[tested.result],
  };
};

export function useBotTaskTest(view: Readonly<GrokBotView> | null) {
  const { flow, run } = useActionFlow<Action>(FAILED);
  const unavailable = view?.key === "usable" ? null : BOT_SETUP_TEXT.taskUnavailable;
  const press = useAction({ run, action: "task", unavailable, task });

  const buttons = useMemo<readonly ActionButton<Action>[]>(
    () => [
      {
        action: "task",
        label: BOT_SETUP_TEXT.sendTask,
        busyLabel: BOT_SETUP_TEXT.sendingTask,
        blocked: unavailable !== null,
        hint: unavailable ?? undefined,
        onClick: press,
        secondary: false,
      },
    ],
    [press, unavailable],
  );

  return { buttons, running: runningAction(flow), result: outcomeOf(flow) };
}
