import { useCallback } from "react";

import {
  GrokBotInputSchema,
  grokBotAddressOf,
} from "../../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { SECRET_KEY_MISSING } from "../base/settings-text.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { useActionForm } from "../kit/use-settings-action.ts";
import type { Task } from "../kit/use-settings-action.ts";
import { removeGrokBot, saveGrokBot } from "./grok-bot-api.ts";
import { GROK_BOT_TEXT, KEY_REASONS } from "./grok-bot-text.ts";

export const GROK_BOT_STATE_ID = "grok-bot-state";

const FAILED = {
  save: GROK_BOT_TEXT.saveFailed,
  remove: GROK_BOT_TEXT.removeFailed,
} as const;

const LABELS = {
  save: { label: GROK_BOT_TEXT.save, busyLabel: GROK_BOT_TEXT.saving },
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

    if ("kind" in response) return { kind: "error", text: SECRET_KEY_MISSING };
    changed(response);
    setAddress(response.webhookUrl ?? "");
    clearKey();

    return { kind: "ok", text: GROK_BOT_TEXT.saved };
  }, [view, address, key, failAddress, setAddress, failKey, clearKey, changed]);
}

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
  return key === "none" ? null : KEY_REASONS[key];
}

export function useGrokBotForm(view: GrokBotView, changed: Changed) {
  const address = useField(view.webhookUrl ?? "");
  const key = useField();
  const save = useSave(view, { address, key }, changed);
  const remove = useRemove(view, address, changed);

  const form = useActionForm({
    check: null,
    failed: FAILED,
    tasks: { save, remove },
    labels: LABELS,
    removable: view.configured,
    saveReason: view.key === "no-sealing-key" ? KEY_REASONS[view.key] : null,
    problemId: GROK_BOT_STATE_ID,
  });

  return { address, key, keyRequired: keyIsRequired(view, address.value), ...form };
}
