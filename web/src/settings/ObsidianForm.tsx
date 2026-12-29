import { useId } from "react";

import type { VaultView } from "../../../src/core/contract/vault-contract.ts";
import { FormField } from "../kit/FormField.tsx";
import { RadioChoice } from "../kit/RadioChoice.tsx";
import { Choices, KeyProblem, SettingRow } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import { BRANCH, FOLDER, REPOSITORY } from "./obsidian-fields.ts";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { ObsidianStatus } from "./ObsidianStatus.tsx";
import { SAVED_TOKEN, TOKEN } from "./token-kinds.ts";
import { OBSIDIAN_PROBLEM_ID, useObsidian } from "./use-obsidian.ts";

const MODES = [
  { value: "github", label: TEXT.githubMode },
  { value: "folder", label: TEXT.folderMode },
] as const;

type Form = ReturnType<typeof useObsidian>;

function Destination({ mode, busy, setMode }: Readonly<Pick<Form, "mode" | "busy" | "setMode">>) {
  const id = useId();

  return (
    <SettingRow id={id} name={TEXT.modeLabel}>
      <Choices labelledBy={id}>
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
      </Choices>
    </SettingRow>
  );
}

function GithubFields({ view, form }: Readonly<{ view: VaultView; form: Readonly<Form> }>) {
  return (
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
        kind={view.mode === "github" && view.token === "saved" ? SAVED_TOKEN : TOKEN}
      />
    </>
  );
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
          <GithubFields view={view} form={form} />
        )}
        <ObsidianStatus view={view} />
        <KeyProblem id={OBSIDIAN_PROBLEM_ID} text={form.problem} />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.outcome} />
    </>
  );
}
