import type { GithubSettingsView } from "../../src/core/contract/github-contract.ts";
import { SECRET_INPUT_MAX } from "../../src/core/contract/secret-input.ts";
import { FormField } from "./FormField.tsx";
import {
  GITHUB_TEXT,
  GUIDE_URL,
  TOKEN_PAGE,
  TOKEN_PLACEHOLDER,
  TOKEN_PROBLEMS,
} from "./github-text.ts";
import { LoadedSection } from "./LoadedSection.tsx";
import { githubException } from "./setting-exceptions.ts";
import { KeyProblem, SettingGuide } from "./SettingParts.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { FIELD_TEXT } from "./text.ts";
import { GITHUB_STATE_ID, useGithubForm } from "./use-github-form.ts";

const TOKEN_KIND = {
  name: "token",
  type: "password",
  autoComplete: "off",
  required: true,
  maxLength: SECRET_INPUT_MAX,
  placeholder: TOKEN_PLACEHOLDER,
} as const;

const SAVED_TOKEN_KIND = { ...TOKEN_KIND, placeholder: FIELD_TEXT.saved } as const;

function GithubForm({
  view,
  changed,
}: Readonly<{ view: GithubSettingsView; changed: (view: GithubSettingsView) => void }>) {
  const form = useGithubForm(view, changed);

  return (
    <>
      <SettingsForm action="/api/settings/github" busy={form.busy} submit={form.submit}>
        <FormField
          field={form.token}
          label={GITHUB_TEXT.fieldLabel}
          kind={view.token === "saved" ? SAVED_TOKEN_KIND : TOKEN_KIND}
          help={GITHUB_TEXT.fieldHelp}
        />
        <KeyProblem id={GITHUB_STATE_ID} text={TOKEN_PROBLEMS[view.token]} />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.result} />
      <div className="flex flex-wrap gap-x-s5">
        <SettingGuide to={TOKEN_PAGE}>{GITHUB_TEXT.createLink}</SettingGuide>
        <SettingGuide to={GUIDE_URL}>{GITHUB_TEXT.guideLink}</SettingGuide>
      </div>
    </>
  );
}

export function GithubSection({
  initial,
}: Readonly<{ initial: Loaded<GithubSettingsView> | undefined }>) {
  return (
    <LoadedSection
      id="github"
      help={GITHUB_TEXT.help}
      loadFailed={GITHUB_TEXT.loadFailed}
      initial={initial}
      exception={githubException}
      Form={GithubForm}
    />
  );
}
