import { useCallback, useMemo } from "react";

import { GrokBotInputSchema, grokBotAddressOf } from "../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { removeGrokBot, saveGrokBot, testGrokBot } from "./grok-bot-api.ts";
import { GROK_BOT_TEXT, KEY_STATES, RESULT_TEXT } from "./grok-bot-text.ts";
import { useField } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import { outcomeOf, useAction, useActionButtons, useActionFlow } from "./use-settings-action.ts";
import type { ActionButton, Task } from "./use-settings-action.ts";

export const GROK_BOT_STATE_ID = "grok-bot-state";

type Action = "save" | "test" | "remove";

const FAILED = {
  save: GROK_BOT_TEXT.saveFailed,
  test: GROK_BOT_TEXT.testFailed,
  remove: GROK_BOT_TEXT.removeFailed,
} as const satisfies Record<Action, string>;

const SAVE_FAILED = { save: GROK_BOT_TEXT.saveFailed } as const;

const LABELS = {
  save: { label: GROK_BOT_TEXT.save, busyLabel: GROK_BOT_TEXT.saving },
  test: { label: GROK_BOT_TEXT.test, busyLabel: GROK_BOT_TEXT.testing },
  remove: { label: GROK_BOT_TEXT.remove, busyLabel: GROK_BOT_TEXT.removing },
} as const;

type Changed = (view: GrokBotView) => void;

interface Fields {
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

function useForget({ address, key }: Readonly<Fields>): () => void {
  const { fail: failAddress, set: setAddress } = address;
  const { fail: failKey, clear: clearKey } = key;

  return useCallback(() => {
    setAddress("");
    clearKey();
    failAddress(null);
    failKey(null);
  }, [setAddress, clearKey, failAddress, failKey]);
}

function useRemove(forget: () => void, changed: Changed): Task {
  return useCallback(async () => {
    const removed = await removeGrokBot();

    if (removed.kind === "in-use") return { kind: "error", text: GROK_BOT_TEXT.removeInUse };

    changed(removed.view);
    forget();

    return { kind: "ok", text: GROK_BOT_TEXT.removed };
  }, [forget, changed]);
}

export function testUnavailable({ key }: Readonly<GrokBotView>): string | null {
  if (key === "saved") return null;

  return key === "none" ? GROK_BOT_TEXT.resultNotConfigured : KEY_STATES[key];
}

export function useWebhookFields(view: GrokBotView, changed: Changed) {
  const address = useField(null, view.webhookUrl ?? "");
  const key = useField();
  const fields = { address, key };
  const save = useSave(view, fields, changed);
  const forget = useForget(fields);

  return { address, key, keyRequired: keyIsRequired(view, address.value), save, forget };
}

export function useWebhookSave(view: GrokBotView, changed: Changed) {
  const webhook = useWebhookFields(view, changed);
  const { flow, run } = useActionFlow<"save">(SAVE_FAILED);
  const unavailable = view.key === "no-sealing-key" ? KEY_STATES["no-sealing-key"] : null;
  const submit = useAction({ run, action: "save", unavailable, task: webhook.save });

  const buttons = useMemo<ReadonlyArray<ActionButton<"save">>>(
    () => [
      {
        action: "save",
        ...LABELS.save,
        blocked: unavailable !== null,
        secondary: false,
      },
    ],
    [unavailable],
  );

  return {
    address: webhook.address,
    key: webhook.key,
    keyRequired: webhook.keyRequired,
    flow,
    result: outcomeOf(flow),
    busy: flow.kind === "running",
    buttons,
    submit,
  };
}

export function useGrokBotForm(view: GrokBotView, changed: Changed) {
  const webhook = useWebhookFields(view, changed);
  const { flow, run } = useActionFlow<Action>(FAILED);

  const unavailable = {
    save: view.key === "no-sealing-key" ? KEY_STATES["no-sealing-key"] : null,
    test: testUnavailable(view),
    remove: view.configured ? null : GROK_BOT_TEXT.removeNothing,
  } as const;

  const submit = useAction({
    run,
    action: "save",
    unavailable: unavailable.save,
    task: webhook.save,
  });

  const testNow = useAction({ run, action: "test", unavailable: unavailable.test, task: test });

  const removeNow = useAction({
    run,
    action: "remove",
    unavailable: unavailable.remove,
    task: useRemove(webhook.forget, changed),
  });

  const buttons = useActionButtons({
    check: "test",
    labels: LABELS,
    unavailable,
    explainedBy: view.key === "none" ? GROK_BOT_STATE_ID : undefined,
    press: { check: testNow, remove: removeNow },
  });

  return {
    address: webhook.address,
    key: webhook.key,
    flow,
    result: outcomeOf(flow),
    busy: flow.kind === "running",
    buttons,
    keyRequired: webhook.keyRequired,
    submit,
  };
}
