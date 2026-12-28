import { createContext, use, useEffect, useRef, useState } from "react";

import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import { FIELD_TEXT } from "../base/text.ts";
import { useLatest } from "../base/use-latest.ts";
import { useTicket } from "../base/use-ticket.ts";
import type { Ticket } from "../base/use-ticket.ts";
import { fetchRedditAccount } from "../data/reddit-account-api.ts";
import { FormField } from "../kit/FormField.tsx";
import { KeyProblem, SettingGuide } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import type { Outcome } from "../kit/use-settings-action.ts";
import {
  accountProblem,
  REDDIT_ACCOUNT_GUIDE_URL,
  REDDIT_ACCOUNT_TEXT,
} from "./reddit-account-text.ts";
import { REDDIT_ACCOUNT_STATE_ID, useRedditAccountForm } from "./use-reddit-account-form.ts";

export const ArchiveFillPickContext = createContext<boolean | undefined>(undefined);

function useRereadAfterArchiveFillPick(
  view: RedditAccountView,
  changed: (view: RedditAccountView) => void,
  { result, ticket }: Readonly<{ result: Outcome | null; ticket: Ticket }>,
): boolean {
  const picked = use(ArchiveFillPickContext);
  const seen = useRef<boolean | undefined>(undefined);
  const [failed, setFailed] = useState<{
    view: RedditAccountView;
    picked: boolean | undefined;
    result: Outcome | null;
  }>();
  const shown = useLatest(result);

  useEffect(() => {
    const reread = async (signal: AbortSignal) => {
      try {
        const read = await fetchRedditAccount(signal);

        if (signal.aborted) return;

        seen.current = picked;
        changed(read);
      } catch {
        if (!signal.aborted) setFailed({ view, picked, result: shown.current });
      }
    };

    const taken = picked === seen.current ? null : ticket.take();

    if (taken !== null) void reread(taken);

    return () => {
      if (taken?.aborted === false) ticket.take();
    };
  }, [picked, view, changed, shown, ticket]);

  return failed?.view === view && failed.picked === picked && failed.result === result;
}

const REREAD_FAILED: Outcome = { kind: "error", text: REDDIT_ACCOUNT_TEXT.loadFailed };

const SESSION_KIND = {
  name: "session",
  type: "password",
  autoComplete: "off",
  required: false,
} as const;

const SESSION_SAVED_KIND = {
  ...SESSION_KIND,
  placeholder: FIELD_TEXT.saved,
} as const;

export function RedditAccountForm({
  view,
  changed,
}: Readonly<{ view: RedditAccountView; changed: (view: RedditAccountView) => void }>) {
  const ticket = useTicket();
  const form = useRedditAccountForm(view, changed, ticket);
  const { result } = form;
  const rereadFailed = useRereadAfterArchiveFillPick(view, changed, { result, ticket });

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
      <SettingsResult outcome={rereadFailed ? REREAD_FAILED : result} />
      <SettingGuide to={REDDIT_ACCOUNT_GUIDE_URL}>{REDDIT_ACCOUNT_TEXT.guideLink}</SettingGuide>
    </>
  );
}
