import { useCallback } from "react";

import { GithubTokenInputSchema } from "../../../src/core/contract/github-contract.ts";
import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { useActionForm } from "../kit/use-settings-action.ts";
import type { Task } from "../kit/use-settings-action.ts";
import { AI_TEXT } from "./ai-text.ts";
import { removeGithubToken, saveGithubToken, verifyGithubToken } from "./github-api.ts";
import { GITHUB_TEXT, refusalText, verifiedText } from "./github-text.ts";
import { credentialOffers } from "./token-kinds.ts";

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

function useRemove(changed: Changed): Task {
  return useCallback(async () => {
    changed(await removeGithubToken());

    return { kind: "ok", text: GITHUB_TEXT.removed };
  }, [changed]);
}

export function useGithubForm(view: GithubSettingsView, changed: Changed) {
  const token = useField();

  const form = useActionForm({
    failed: FAILED,
    tasks: { save: useSave(token, changed), check: verify, remove: useRemove(changed) },
    labels: LABELS,
    ...credentialOffers(view.token),
    saveReason: view.token === "no-sealing-key" ? AI_TEXT["secret-missing"] : null,
    problemId: GITHUB_STATE_ID,
  });

  return { token, ...form };
}
