import { useCallback, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { z } from "zod";

import {
  VaultInputSchema,
  VaultVerifyInputSchema,
} from "../../../src/core/contract/vault-contract.ts";
import type { VaultRefusal, VaultView } from "../../../src/core/contract/vault-contract.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { useActionForm } from "../kit/use-settings-action.ts";
import type { Outcome, Task } from "../kit/use-settings-action.ts";
import { AI_TEXT } from "./ai-text.ts";
import { removeObsidian, saveObsidian, verifyObsidian } from "./obsidian-api.ts";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";

type FormFieldKey = "repository" | "branch" | "token" | "folder";
type FailField = (field: FormFieldKey, message: string) => void;
type Failures = Readonly<{ set: FailField; clear: () => void }>;

const REASONS = {
  "secret-missing": AI_TEXT["secret-missing"],
  "not-configured": TEXT.missing,
  "wrong-token": TEXT.wrongToken,
  "not-found": TEXT.notFound,
  permission: TEXT.permission,
  "rate-limited": TEXT.rateLimited,
  unreachable: TEXT.unreachable,
  "github-error": TEXT.githubError,
  timeout: TEXT.timeout,
  "folder-unavailable": TEXT.folderUnavailable,
  "folder-missing": TEXT.folderMissing,
  "folder-permission": TEXT.folderPermission,
  "folder-path": TEXT.folderPath,
  "folder-full": TEXT.folderFull,
  "folder-links": TEXT.folderLinks,
  "folder-failed": TEXT.folderFailed,
  "vault-busy": TEXT.vaultBusy,
} satisfies Readonly<Record<VaultRefusal["reason"], string>>;

const FIELD_OF = {
  "secret-missing": null,
  "not-configured": null,
  "wrong-token": null,
  "not-found": null,
  permission: null,
  "rate-limited": null,
  unreachable: null,
  "github-error": null,
  timeout: null,
  "folder-unavailable": null,
  "folder-missing": "folder",
  "folder-permission": "folder",
  "folder-path": "folder",
  "folder-full": "folder",
  "folder-links": "folder",
  "folder-failed": null,
  "vault-busy": null,
} satisfies Readonly<Record<VaultRefusal["reason"], FormFieldKey | null>>;

type SendAction = "save" | "verify";
type Action = SendAction | "remove";
type Draft =
  | Readonly<{ mode: "github"; repository: string; branch: string; token: string }>
  | Readonly<{ mode: "folder"; folder: string }>;
type Mode = Draft["mode"];

const FAILED = {
  save: TEXT.saveFailed,
  verify: TEXT.verifyFailed,
  remove: TEXT.removeFailed,
} as const satisfies Record<Action, string>;

const LABELS = {
  save: { label: TEXT.save, busyLabel: TEXT.saving },
  verify: { label: TEXT.verify, busyLabel: TEXT.verifying },
  remove: { label: TEXT.remove, busyLabel: TEXT.removing },
} as const;

function useClearingField(value: string): FieldState {
  const field = useField(value);
  const { change, fail } = field;
  const edit = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      fail(null);
      change(event);
    },
    [change, fail],
  );
  return { ...field, change: edit };
}

function useDraft(view: VaultView) {
  const [mode, setMode] = useState<Mode>(view.mode === "folder" ? "folder" : "github");
  const repository = useClearingField(view.mode === "github" ? view.repository : "");
  const branch = useClearingField(view.mode === "github" ? view.branch : "main");
  const folder = useClearingField(view.mode === "folder" ? view.folder : "");
  const token = useClearingField("");
  const fields = useMemo<Draft>(
    () =>
      mode === "folder"
        ? { mode, folder: folder.value }
        : { mode, repository: repository.value, branch: branch.value, token: token.value },
    [mode, folder.value, repository.value, branch.value, token.value],
  );

  const failures = useMemo<Failures>(
    () => ({
      set: (key, message) => {
        ({ repository, branch, token, folder })[key].fail(message);
      },
      clear: () => {
        for (const field of [repository, branch, token, folder]) field.fail(null);
      },
    }),
    [repository, branch, token, folder],
  );
  return { mode, setMode, repository, branch, folder, token, fields, failures };
}

function useTasks(
  fields: Draft,
  changed: (view: VaultView) => void,
  clear: () => void,
  failures: Failures,
) {
  return useMemo(() => {
    const perform =
      (action: Action): Task =>
      () =>
        performObsidian(action, fields, changed, clear, failures);

    return { save: perform("save"), verify: perform("verify"), remove: perform("remove") };
  }, [fields, changed, clear, failures]);
}

export const OBSIDIAN_PROBLEM_ID = "obsidian-problem";

function unwritableReason(mode: Mode, view: VaultView): string | null {
  if (mode === "folder") return view.folderAvailable ? null : TEXT.folderUnavailable;

  return view.token === "no-sealing-key" ? AI_TEXT["secret-missing"] : null;
}

function problemOf(mode: Mode, view: VaultView): string | null {
  return mode === "github" && view.token === "unreadable"
    ? TEXT.unreadable
    : unwritableReason(mode, view);
}

function useActions(
  view: VaultView,
  { mode, fields, token, failures }: Readonly<ReturnType<typeof useDraft>>,
  changed: (view: VaultView) => void,
) {
  const unwritable = unwritableReason(mode, view);

  return useActionForm({
    check: "verify",
    failed: FAILED,
    tasks: useTasks(fields, changed, token.clear, failures),
    labels: LABELS,
    unavailable: {
      save: unwritable,
      verify: unwritable,
      remove: view.mode === "none" ? TEXT.missing : null,
    },
    explainedBy: unwritable === null ? undefined : OBSIDIAN_PROBLEM_ID,
  });
}

export function useObsidian(view: VaultView, changed: (view: VaultView) => void) {
  const draft = useDraft(view);
  const { running, submit, buttons, busy, result } = useActions(view, draft, changed);
  const { mode, setMode, folder, repository, branch, token } = draft;

  return {
    mode,
    setMode,
    folder,
    repository,
    branch,
    token,
    submit,
    buttons,
    problem: problemOf(mode, view),
    busy,
    running,
    outcome: result,
  };
}

async function performObsidian(
  action: Action,
  fields: Draft,
  changed: (view: VaultView) => void,
  clear: () => void,
  failures: Failures,
): Promise<Outcome | null> {
  failures.clear();
  const result = await (action === "remove" ? removeObsidian() : sendObsidian(action, fields));
  if ("kind" in result) {
    if (result.kind === "field") {
      failures.set(result.field, result.text);
      return null;
    }
    if (result.kind === "refused") {
      const text = REASONS[result.reason];
      const field = fields.mode === "folder" ? FIELD_OF[result.reason] : null;
      if (field === null) return { kind: "error", text };
      failures.set(field, text);
      return null;
    }
    return { kind: "ok", text: fields.mode === "folder" ? TEXT.folderVerified : TEXT.verified };
  }
  changed(result);
  if (action === "save" && fields.mode === "github") clear();
  return { kind: "ok", text: action === "remove" ? TEXT.removed : TEXT.saved };
}

const GithubField = z.enum(["repository", "branch", "token"]).catch("token");

const INVALID_GITHUB = {
  repository: TEXT.invalidRepository,
  branch: TEXT.invalidBranch,
  token: TEXT.invalidToken,
} as const satisfies Record<z.infer<typeof GithubField>, string>;

function invalidField(field: PropertyKey | undefined, fields: Draft) {
  if (fields.mode === "folder") {
    return { kind: "field", field: "folder", text: TEXT.folderInvalid } as const;
  }
  const key = GithubField.parse(field);
  return { kind: "field", field: key, text: INVALID_GITHUB[key] } as const;
}

function sendObsidian(action: SendAction, fields: Draft) {
  if (action === "save") {
    const input = VaultInputSchema.safeParse(fields);
    return input.success
      ? saveObsidian(input.data)
      : invalidField(input.error.issues[0]?.path[0], fields);
  }
  const candidate =
    fields.mode === "github" && fields.token === ""
      ? { mode: fields.mode, repository: fields.repository, branch: fields.branch }
      : fields;
  const input = VaultVerifyInputSchema.safeParse(candidate);
  return input.success
    ? verifyObsidian(input.data)
    : invalidField(input.error.issues[0]?.path[0], fields);
}
