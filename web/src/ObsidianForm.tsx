import { useEffect, useId, useRef, useState } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import type { VaultView } from "../../src/core/contract/vault-contract.ts";
import { Alert } from "./Alert.tsx";
import { FormField } from "./FormField.tsx";
import { fetchObsidian } from "./obsidian-api.ts";
import { BRANCH, FOLDER, REPOSITORY, TOKEN } from "./obsidian-fields.ts";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { RadioChoice } from "./RadioChoice.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { useObsidian } from "./use-obsidian.ts";

const MODES = [
  { value: "github", label: TEXT.githubMode },
  { value: "folder", label: TEXT.folderMode },
] as const;

type Form = ReturnType<typeof useObsidian>;

function Destination({ mode, busy, setMode }: Readonly<Pick<Form, "mode" | "busy" | "setMode">>) {
  const id = useId();

  return (
    <div className="fld">
      <span className="label" id={id}>
        {TEXT.modeLabel}
      </span>
      <div className="st-seg" role="radiogroup" aria-labelledby={id}>
        {MODES.map(({ value, label }) => (
          <RadioChoice
            key={value}
            id={`${id}-${value}`}
            name="mode"
            value={value}
            label={label}
            checked={mode === value}
            disabled={busy}
            inputValue={value}
            pick={setMode}
          />
        ))}
      </div>
    </div>
  );
}

type FolderView = Extract<VaultView, { mode: "folder" }>;

function useConflicts(view: FolderView) {
  const status = useRef<HTMLParagraphElement>(null);
  const [observed, setObserved] = useState({ view, conflicts: view.conflicts });
  const conflicts = observed.view === view ? observed.conflicts : view.conflicts;

  useEffect(() => {
    const node = status.current;
    if (node === null) return NOTHING;

    let disposed = false;
    let visible = false;
    let pending: AbortController | null = null;
    const refresh = (): void => {
      pending?.abort();
      if (disposed || !visible || document.hidden) return;

      const controller = new AbortController();
      pending = controller;
      void fetchObsidian(controller.signal).then((result) => {
        if (
          !controller.signal.aborted &&
          result.mode === "folder" &&
          result.folder === view.folder
        ) {
          setObserved({ view, conflicts: result.conflicts });
        }
        return null;
      }, NOTHING);
    };
    const watcher = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting === true;
      refresh();
    });
    watcher.observe(node);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pending?.abort();
      disposed = true;
      watcher.disconnect();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [view]);

  return { status, conflicts };
}

function FolderStatus({ view }: Readonly<{ view: FolderView }>) {
  const { status, conflicts } = useConflicts(view);
  return (
    <>
      <p ref={status}>{TEXT.folderConfigured}</p>
      {conflicts.map((path) => (
        <Alert key={path} text={TEXT.conflict.replace("{path}", () => path)} />
      ))}
    </>
  );
}

function VaultStatus({ view }: Readonly<{ view: VaultView }>) {
  if (view.mode === "folder") return <FolderStatus key={view.folder} view={view} />;
  if (view.token === "none") return null;

  return <p>{view.token === "saved" ? TEXT.configured : TEXT.unreadable}</p>;
}

export function ObsidianForm({
  view,
  changed,
}: Readonly<{ view: VaultView; changed: (view: VaultView) => void }>) {
  const form = useObsidian(view, changed);
  return (
    <>
      <SettingsForm action="/api/settings/obsidian" busy={form.busy} submit={form.submit}>
        {view.folderAvailable ? (
          <Destination mode={form.mode} busy={form.busy} setMode={form.setMode} />
        ) : null}
        {form.mode === "folder" ? (
          <FormField
            field={form.folder}
            label={TEXT.folderLabel}
            help={TEXT.folderHelp}
            kind={FOLDER}
          />
        ) : (
          <>
            <FormField
              field={form.repository}
              label={TEXT.repositoryLabel}
              help={TEXT.repositoryHelp}
              kind={REPOSITORY}
            />
            <FormField
              field={form.branch}
              label={TEXT.branchLabel}
              help={TEXT.branchHelp}
              kind={BRANCH}
            />
            <FormField
              field={form.token}
              label={TEXT.tokenLabel}
              help={TEXT.tokenHelp}
              kind={TOKEN}
            />
          </>
        )}
        <VaultStatus view={view} />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.outcome} />
    </>
  );
}
