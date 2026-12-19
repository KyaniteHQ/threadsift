import { useCallback, useEffect, useId, useRef, useState } from "react";

import type { VaultView } from "../../src/core/contract/vault-contract.ts";
import { Alert } from "./Alert.tsx";
import { FormField } from "./FormField.tsx";
import { fetchObsidian } from "./obsidian-api.ts";
import { BRANCH, FOLDER, REPOSITORY, TOKEN } from "./obsidian-fields.ts";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { RadioChoice } from "./RadioChoice.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { useObsidian } from "./use-obsidian.ts";
import { usePolling } from "./use-polling.ts";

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

function useVisibleStatus(refresh: () => Promise<void>, stop: () => void) {
  const status = useRef<HTMLParagraphElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = status.current;

    let disposed = false;
    let intersecting = false;
    const update = () => {
      if (disposed) return;
      const active = intersecting && !document.hidden;
      setVisible(active);
      if (active) void refresh();
      else stop();
    };
    const watcher = new IntersectionObserver((entries) => {
      intersecting = entries.at(-1)?.isIntersecting === true;
      update();
    });
    if (node) watcher.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => {
      disposed = true;
      stop();
      watcher.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, stop]);

  usePolling(visible, refresh);
  return status;
}

function useConflicts(view: FolderView) {
  const [observed, setObserved] = useState({ view, conflicts: view.conflicts });
  const conflicts = observed.view === view ? observed.conflicts : view.conflicts;
  const pending = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (pending.current || document.hidden) return;
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await fetchObsidian(controller.signal).catch(() => null);
      if (
        !controller.signal.aborted &&
        result?.mode === "folder" &&
        result.folder === view.folder
      ) {
        setObserved({ view, conflicts: result.conflicts });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [view]);

  const stop = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
  }, []);
  const status = useVisibleStatus(refresh, stop);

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
  switch (view.mode) {
    case "none":
      return null;
    case "folder":
      return <FolderStatus key={view.folder} view={view} />;
    case "github":
      if (view.token === "none" || view.token === "no-sealing-key") return null;

      return <p>{view.token === "saved" ? TEXT.configured : TEXT.unreadable}</p>;
    default:
      return view satisfies never;
  }
}

export function ObsidianForm({
  view,
  changed,
}: Readonly<{ view: VaultView; changed: (view: VaultView) => void }>) {
  const form = useObsidian(view, changed);
  return (
    <>
      <SettingsForm action="/api/settings/obsidian" busy={form.busy} submit={form.submit}>
        {view.folderAvailable || view.mode === "folder" ? (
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
