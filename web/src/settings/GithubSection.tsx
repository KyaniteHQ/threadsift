import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { ACTIONS_CLASS } from "../kit/button-class.ts";
import { FormField } from "../kit/FormField.tsx";
import { GuideLink, KeyProblem } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import {
  GITHUB_TEXT,
  GUIDE_URL,
  TOKEN_PAGE,
  TOKEN_PLACEHOLDER,
  TOKEN_PROBLEMS,
} from "./github-text.ts";
import { LoadedSection } from "./LoadedSection.tsx";
import { githubState } from "./setting-state.ts";
import { TOKEN, tokenHint } from "./token-kinds.ts";
import { GITHUB_STATE_ID, useGithubForm } from "./use-github-form.ts";

const NEW_TOKEN = { ...TOKEN, placeholder: TOKEN_PLACEHOLDER } as const;

function GithubForm({
  view,
  changed,
}: Readonly<{ view: GithubSettingsView; changed: (view: GithubSettingsView) => void }>) {
  const form = useGithubForm(view, changed);

  return (
    <>
      <p>{GITHUB_TEXT.help}</p>
      <SettingsForm action="/api/settings/github" busy={form.busy} submit={form.submit}>
        <FormField
          field={form.token}
          label={GITHUB_TEXT.fieldLabel}
          kind={NEW_TOKEN}
          help={GITHUB_TEXT.fieldHelp}
          hint={tokenHint(view.token)}
        />
        <KeyProblem id={GITHUB_STATE_ID} text={TOKEN_PROBLEMS[view.token]} />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.result} />
      <div className={ACTIONS_CLASS}>
        <GuideLink to={TOKEN_PAGE}>{GITHUB_TEXT.createLink}</GuideLink>
        <GuideLink to={GUIDE_URL}>{GITHUB_TEXT.guideLink}</GuideLink>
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
      loadFailed={GITHUB_TEXT.loadFailed}
      initial={initial}
      stateOf={githubState}
      Form={GithubForm}
    />
  );
}
