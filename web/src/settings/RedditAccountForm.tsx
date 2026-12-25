import { createContext, use, useEffect, useRef, useState } from "react";

import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import { FIELD_TEXT } from "../base/text.ts";
import { fetchRedditAccount } from "../data/reddit-account-api.ts";
import {
  accountProblem,
  REDDIT_ACCOUNT_GUIDE_URL,
  REDDIT_ACCOUNT_TEXT,
} from "../data/reddit-account-text.ts";
import { FormField } from "../kit/FormField.tsx";
import { KeyProblem, SettingGuide } from "../kit/SettingParts.tsx";
import type { Outcome } from "../kit/use-settings-action.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { REDDIT_ACCOUNT_STATE_ID, useRedditAccountForm } from "./use-reddit-account-form.ts";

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
} as const;

const SESSION_SAVED_KIND = {
  ...SESSION_KIND,
  placeholder: FIELD_TEXT.saved,
} as const;

export function RedditAccountForm({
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
          <div className="mb-s4">
            <SettingsActions running={form.running} buttons={form.extension} />
          </div>
        )}
        <FormField
          field={form.session}
          label={REDDIT_ACCOUNT_TEXT.fieldLabel}
          kind={form.saved ? SESSION_SAVED_KIND : SESSION_KIND}
          help={REDDIT_ACCOUNT_TEXT.fieldHelp}
        />
        <KeyProblem id={REDDIT_ACCOUNT_STATE_ID} text={accountProblem(view)} />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={rereadFailed ? REREAD_FAILED : form.result} />
      <SettingGuide to={REDDIT_ACCOUNT_GUIDE_URL}>{REDDIT_ACCOUNT_TEXT.guideLink}</SettingGuide>
    </>
  );
}
