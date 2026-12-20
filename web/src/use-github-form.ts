import { useCallback } from "react";

import { GithubTokenInputSchema } from "../../src/core/contract/github-contract.ts";
import type { GithubSettingsView } from "../../src/core/contract/github-contract.ts";
import { AI_TEXT } from "./ai-text.ts";
import { credentialReasons } from "./credential-reasons.ts";
import { removeGithubToken, saveGithubToken, verifyGithubToken } from "./github-api.ts";
import { GITHUB_TEXT, TOKEN_STATES, refusalText, verifiedText } from "./github-text.ts";
import { useField } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import { useActionForm } from "./use-settings-action.ts";
import type { Task } from "./use-settings-action.ts";

export const GITHUB_STATE_ID = "github-state";

const FAILED = {
  save: GITHUB_TEXT.saveFailed,
  verify: GITHUB_TEXT.verifyFailed,
  remove: GITHUB_TEXT.removeFailed,
} as const;

type Changed = (view: GithubSettingsView) => void;

const LABELS = {
  save: { label: GITHUB_TEXT.save, busyLabel: GITHUB_TEXT.saving },
  verify: { label: GITHUB_TEXT.verify, busyLabel: GITHUB_TEXT.verifying },
  remove: { label: GITHUB_TEXT.remove, busyLabel: GITHUB_TEXT.removing },
} as const;

function useSave(token: FieldState, changed: Changed): Task {
  const { value, fail, clear } = token;

  return useCallback(async () => {
    const input = GithubTokenInputSchema.safeParse({ token: value });

    if (!input.success) {
      fail(GITHUB_TEXT.invalidToken);

      return null;
    }

    fail(null);
    const response = await saveGithubToken(input.data);

    if ("kind" in response) return { kind: "error", text: refusalText(response) };
    changed(response);
    clear();

    return { kind: "ok", text: GITHUB_TEXT.saved };
  }, [value, fail, clear, changed]);
}

const verify: Task = async () => {
  const response = await verifyGithubToken();

  return response.kind === "verified"
    ? { kind: "ok", text: verifiedText(response.limit, response.remaining) }
    : { kind: "error", text: refusalText(response) };
};

function useRemove(token: FieldState, changed: Changed): Task {
  const { fail, clear } = token;

  return useCallback(async () => {
    changed(await removeGithubToken());
    clear();
    fail(null);

    return { kind: "ok", text: GITHUB_TEXT.removed };
  }, [changed, clear, fail]);
}

const WORDS = {
  noSealingKey: AI_TEXT["secret-missing"],
  noCredential: GITHUB_TEXT.notConfigured,
  unreadable: TOKEN_STATES.unreadable,
  removeNothing: GITHUB_TEXT.removeNothing,
} as const;

export function useGithubForm(view: GithubSettingsView, changed: Changed) {
  const token = useField();

  const form = useActionForm({
    check: "verify",
    failed: FAILED,
    tasks: { save: useSave(token, changed), verify, remove: useRemove(token, changed) },
    labels: LABELS,
    unavailable: credentialReasons(view.token, WORDS),
    explainedBy: view.token === "none" ? GITHUB_STATE_ID : undefined,
  });

  return { token, ...form, secretMissing: view.token === "no-sealing-key" };
}
