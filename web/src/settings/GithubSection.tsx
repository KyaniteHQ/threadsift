import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { githubException } from "../base/setting-exceptions.ts";
import { FormField } from "../kit/FormField.tsx";
import { KeyProblem, SettingGuide } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import { fetchGithubSettings } from "./github-api.ts";
import {
  GITHUB_TEXT,
  GUIDE_URL,
  TOKEN_PAGE,
  TOKEN_PLACEHOLDER,
  TOKEN_PROBLEMS,
} from "./github-text.ts";
import { LoadedSection } from "./LoadedSection.tsx";
import { SAVED_TOKEN, TOKEN } from "./token-kinds.ts";
import { GITHUB_STATE_ID, useGithubForm } from "./use-github-form.ts";

const NEW_TOKEN = { ...TOKEN, placeholder: TOKEN_PLACEHOLDER } as const;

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
          kind={view.token === "saved" ? SAVED_TOKEN : NEW_TOKEN}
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
      read={fetchGithubSettings}
      exception={githubException}
      Form={GithubForm}
    />
  );
}
