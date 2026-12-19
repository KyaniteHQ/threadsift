import { useCallback, useMemo, useState } from "react";
import type { ChangeEvent } from "react";

import {
  VaultInputSchema,
  VaultVerifyInputSchema,
} from "../../src/core/contract/vault-contract.ts";
import type { VaultRefusal, VaultView } from "../../src/core/contract/vault-contract.ts";
import { AI_TEXT } from "./ai-text.ts";
import { removeObsidian, saveObsidian, verifyObsidian } from "./obsidian-api.ts";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { useField } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import {
  outcomeOf,
  runningAction,
  useAction,
  useActionButtons,
  useActionFlow,
} from "./use-settings-action.ts";
import type { Outcome, Task } from "./use-settings-action.ts";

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

type Action = "save" | "verify" | "remove";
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
  const field = useField(null, value);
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

function unwritableReason(mode: Mode, view: VaultView): string | null {
  if (mode === "folder") return view.folderAvailable ? null : TEXT.folderUnavailable;

  return view.token === "no-sealing-key" ? AI_TEXT["secret-missing"] : null;
}

function useActions(
  view: VaultView,
  { mode, fields, token, failures }: Readonly<ReturnType<typeof useDraft>>,
  changed: (view: VaultView) => void,
) {
  const { flow, run } = useActionFlow<Action>(FAILED);
  const unwritable = unwritableReason(mode, view);
  const unavailable = {
    save: unwritable,
    verify: unwritable,
    remove: view.mode === "none" ? TEXT.missing : null,
  } as const;

  const task = useTasks(fields, changed, token.clear, failures);

  const submit = useAction({
    run,
    action: "save",
    unavailable: unavailable.save,
    task: task.save,
  });

  const verifyNow = useAction({
    run,
    action: "verify",
    unavailable: unavailable.verify,
    task: task.verify,
  });

  const removeNow = useAction({
    run,
    action: "remove",
    unavailable: unavailable.remove,
    task: task.remove,
  });

  const buttons = useActionButtons({
    check: "verify",
    labels: LABELS,
    unavailable,
    showReason: unwritable !== null,
    press: { check: verifyNow, remove: removeNow },
  });

  return { flow, submit, buttons };
}

export function useObsidian(view: VaultView, changed: (view: VaultView) => void) {
  const draft = useDraft(view);
  const { flow, submit, buttons } = useActions(view, draft, changed);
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
    busy: flow.kind === "running",
    running: runningAction(flow),
    outcome: outcomeOf(flow),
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
  clear();
  return { kind: "ok", text: action === "remove" ? TEXT.removed : TEXT.saved };
}

function invalidField(field: PropertyKey | undefined, fields: Draft) {
  if (fields.mode === "folder") {
    return { kind: "field", field: "folder", text: TEXT.folderInvalid } as const;
  }
  const key = field === "repository" || field === "branch" ? field : "token";
  const texts = {
    repository: TEXT.invalidRepository,
    branch: TEXT.invalidBranch,
    token: TEXT.invalidToken,
  };
  return { kind: "field", field: key, text: texts[key] } as const;
}

function sendObsidian(action: "save" | "verify", fields: Draft) {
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
