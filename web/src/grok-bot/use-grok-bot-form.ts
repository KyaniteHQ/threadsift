import { useCallback, useMemo, useState } from "react";

import {
  GrokBotInputSchema,
  grokBotAddressOf,
} from "../../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import {
  outcomeOf,
  runningAction,
  useAction,
  useActionFlow,
  useActionForm,
} from "../kit/use-settings-action.ts";
import type { ActionButton, Task } from "../kit/use-settings-action.ts";
import { removeGrokBot, saveGrokBot, testGrokBot } from "./grok-bot-api.ts";
import { GROK_BOT_TEXT, KEY_STATES, RESULT_TEXT } from "./grok-bot-text.ts";

export const GROK_BOT_STATE_ID = "grok-bot-state";

const FAILED = {
  save: GROK_BOT_TEXT.saveFailed,
  test: GROK_BOT_TEXT.testFailed,
  remove: GROK_BOT_TEXT.removeFailed,
} as const;

const SAVE_FAILED = { save: GROK_BOT_TEXT.saveFailed } as const;

const LABELS = {
  save: { label: GROK_BOT_TEXT.save, busyLabel: GROK_BOT_TEXT.saving },
  test: { label: GROK_BOT_TEXT.test, busyLabel: GROK_BOT_TEXT.testing },
  remove: { label: GROK_BOT_TEXT.remove, busyLabel: GROK_BOT_TEXT.removing },
} as const;

type Changed = (view: GrokBotView) => void;

export interface Fields {
  readonly address: FieldState;
  readonly key: FieldState;
}

function keyIsRequired(view: Readonly<GrokBotView>, address: string): boolean {
  return view.key !== "saved" || grokBotAddressOf(address) !== view.webhookUrl;
}

function problemOf(
  view: Readonly<GrokBotView>,
  { address, key }: Readonly<Fields>,
): { readonly field: FieldState; readonly text: string } | null {
  const input = GrokBotInputSchema.safeParse({
    webhookUrl: address.value,
    key: key.value === "" ? undefined : key.value,
  });

  if (input.success) {
    return key.value === "" && keyIsRequired(view, address.value)
      ? { field: key, text: GROK_BOT_TEXT.keyNeeded }
      : null;
  }

  return input.error.issues.some(({ path }) => path[0] === "webhookUrl")
    ? { field: address, text: GROK_BOT_TEXT.invalidAddress }
    : { field: key, text: GROK_BOT_TEXT.invalidKey };
}

function useSave(view: Readonly<GrokBotView>, fields: Readonly<Fields>, changed: Changed): Task {
  const { address, key } = fields;
  const { fail: failAddress, set: setAddress } = address;
  const { fail: failKey, clear: clearKey } = key;

  return useCallback(async () => {
    const problem = problemOf(view, { address, key });

    failAddress(null);
    failKey(null);

    if (problem !== null) {
      problem.field.fail(problem.text);

      return null;
    }

    const response = await saveGrokBot({
      webhookUrl: address.value.trim(),
      key: key.value === "" ? undefined : key.value,
    });

    if ("kind" in response) return { kind: "error", text: RESULT_TEXT[response.reason] };
    changed(response);
    setAddress(response.webhookUrl ?? "");
    clearKey();

    return { kind: "ok", text: GROK_BOT_TEXT.saved };
  }, [view, address, key, failAddress, setAddress, failKey, clearKey, changed]);
}

const test: Task = async () => {
  const result = await testGrokBot();

  return { kind: result === "ok" ? "ok" : "error", text: RESULT_TEXT[result] };
};

function useRemove(view: Readonly<GrokBotView>, address: FieldState, changed: Changed): Task {
  const { value, set } = address;

  return useCallback(async () => {
    const removed = await removeGrokBot();

    if (removed.kind === "in-use") return { kind: "error", text: GROK_BOT_TEXT.removeInUse };

    changed(removed.view);

    if (view.webhookUrl !== null && grokBotAddressOf(value) === view.webhookUrl) set("");

    return { kind: "ok", text: GROK_BOT_TEXT.removed };
  }, [changed, set, value, view.webhookUrl]);
}

export function keyProblem({ key }: Readonly<GrokBotView>): string | null {
  return key === "saved" || key === "none" ? null : KEY_STATES[key];
}

export function testUnavailable({ key }: Readonly<GrokBotView>): string | null {
  if (key === "saved") return null;

  return key === "none" ? GROK_BOT_TEXT.resultNotConfigured : KEY_STATES[key];
}

function saveUnavailable({ key }: Readonly<GrokBotView>): string | null {
  return key === "no-sealing-key" ? KEY_STATES[key] : null;
}

function useWebhookFields(view: GrokBotView, changed: Changed) {
  const saved = view.webhookUrl ?? "";
  const address = useField(saved);
  const [seen, setSeen] = useState(saved);
  const key = useField();
  const fields = { address, key };
  const save = useSave(view, fields, changed);

  if (saved !== seen) {
    setSeen(saved);
    if (address.value === seen && key.value === "") address.set(saved);
  }

  return { address, key, keyRequired: keyIsRequired(view, address.value), save };
}

export function useWebhookSave(view: GrokBotView, changed: Changed) {
  const { save, ...fields } = useWebhookFields(view, changed);
  const { flow, run } = useActionFlow<"save">(SAVE_FAILED);
  const unavailable = saveUnavailable(view);
  const submit = useAction({ run, action: "save", unavailable, task: save });

  const buttons = useMemo<ReadonlyArray<ActionButton<"save">>>(
    () => [
      {
        action: "save",
        ...LABELS.save,
        blocked: unavailable !== null,
        reasonId: unavailable === null ? undefined : GROK_BOT_STATE_ID,
        tone: "outlined",
      },
    ],
    [unavailable],
  );

  return {
    ...fields,
    running: runningAction(flow),
    result: outcomeOf(flow),
    busy: flow.kind === "running",
    buttons,
    submit,
  };
}

export function useGrokBotForm(view: GrokBotView, changed: Changed) {
  const { save, ...fields } = useWebhookFields(view, changed);

  const form = useActionForm({
    check: "test",
    failed: FAILED,
    tasks: { save, test, remove: useRemove(view, fields.address, changed) },
    labels: LABELS,
    unavailable: {
      save: saveUnavailable(view),
      test: testUnavailable(view),
      remove: view.configured ? null : GROK_BOT_TEXT.removeNothing,
    },
    explainedBy: keyProblem(view) === null ? undefined : GROK_BOT_STATE_ID,
    checkTip: GROK_BOT_TEXT.testCost,
  });

  return { ...fields, ...form };
}
