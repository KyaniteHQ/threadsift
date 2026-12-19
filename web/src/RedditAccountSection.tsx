import { createContext, use, useEffect, useRef, useState } from "react";

import type { RedditAccountView } from "../../src/core/contract/reddit-account-contract.ts";
import { FormField } from "./FormField.tsx";
import type { SectionSpec } from "./LoadedSection.tsx";
import { fetchRedditAccount } from "./reddit-account-api.ts";
import { REDDIT_ACCOUNT_GUIDE_URL, REDDIT_ACCOUNT_TEXT, stateText } from "./reddit-account-text.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { useRedditAccountForm, REDDIT_ACCOUNT_STATE_ID } from "./use-reddit-account-form.ts";
import { runningAction } from "./use-settings-action.ts";
import type { Outcome } from "./use-settings-action.ts";

export const ArchiveFillPickContext = createContext<boolean | undefined>(undefined);

function useRereadAfterArchiveFillPick(
  view: RedditAccountView,
  changed: (view: RedditAccountView) => void,
): boolean {
  const picked = use(ArchiveFillPickContext);
  const seen = useRef<boolean | undefined>(undefined);
  const [failed, setFailed] = useState<{ view: RedditAccountView; picked: boolean | undefined }>();

  useEffect(() => {
    const controller = new AbortController();

    const reread = async () => {
      try {
        const read = await fetchRedditAccount(controller.signal);

        if (controller.signal.aborted) return;

        seen.current = picked;
        changed(read);
      } catch {
        if (!controller.signal.aborted) setFailed({ view, picked });
      }
    };

    if (picked !== seen.current) void reread();

    return () => {
      controller.abort();
    };
  }, [picked, view, changed]);

  return failed?.view === view && failed.picked === picked;
}

const REREAD_FAILED: Outcome = { kind: "error", text: REDDIT_ACCOUNT_TEXT.loadFailed };

const SESSION_KIND = {
  name: "session",
  type: "password",
  autoComplete: "off",
  mono: true,
} as const;

const SESSION_SAVED_KIND = {
  ...SESSION_KIND,
  placeholder: REDDIT_ACCOUNT_TEXT.fieldPlaceholder,
} as const;

function RedditAccountForm({
  view,
  changed,
}: Readonly<{ view: RedditAccountView; changed: (view: RedditAccountView) => void }>) {
  const form = useRedditAccountForm(view, changed);
  const rereadFailed = useRereadAfterArchiveFillPick(view, changed);

  return (
    <>
      <SettingsForm
        action="/api/settings/reddit-account"
        busy={form.busy}
        submit={form.submit}
        noValidate
      >
        {form.extension.length === 0 ? null : (
          <>
            <SettingsActions running={runningAction(form.flow)} buttons={form.extension} />
            <p className="fld-help">{REDDIT_ACCOUNT_TEXT.pasteLead}</p>
          </>
        )}
        <FormField
          field={form.session}
          label={REDDIT_ACCOUNT_TEXT.fieldLabel}
          kind={form.saved ? SESSION_SAVED_KIND : SESSION_KIND}
          help={REDDIT_ACCOUNT_TEXT.fieldHelp}
        />
        <p id={REDDIT_ACCOUNT_STATE_ID}>{stateText(view)}</p>
        <SettingsActions running={runningAction(form.flow)} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={rereadFailed ? REREAD_FAILED : form.result} />
    </>
  );
}

export const REDDIT_ACCOUNT_SECTION: SectionSpec<RedditAccountView> = {
  id: "reddit-account",
  title: REDDIT_ACCOUNT_TEXT.sectionTitle,
  intro: REDDIT_ACCOUNT_TEXT.intro,
  loadFailed: REDDIT_ACCOUNT_TEXT.loadFailed,
  foot: (
    <a
      className="fl-link gh-link"
      href={REDDIT_ACCOUNT_GUIDE_URL}
      target="_blank"
      rel="noopener noreferrer"
    >
      {REDDIT_ACCOUNT_TEXT.guideLink}
    </a>
  ),
  Form: RedditAccountForm,
};
