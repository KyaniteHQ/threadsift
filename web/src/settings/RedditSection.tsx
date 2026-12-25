import { useCallback, useState } from "react";

import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import type { RedditSettings } from "../../../src/core/contract/reddit-contract.ts";
import { redditException } from "../base/setting-exceptions.ts";
import { REDDIT_ACCOUNT_TEXT } from "../data/reddit-account-text.ts";
import { SETTING_FORM } from "../kit/SettingParts.tsx";
import { LoadedPart } from "./LoadedSection.tsx";
import { saveRedditSettings } from "./reddit-api.ts";
import { REDDIT_TEXT } from "./reddit-text.ts";
import { ArchiveFillPickContext, RedditAccountForm } from "./RedditAccountForm.tsx";
import { SavedToggle } from "./SavedToggle.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsSection } from "./SettingsSection.tsx";

const saveArchiveFill = (archiveFill: boolean) => saveRedditSettings({ archiveFill });

const ARCHIVE_TEXT = {
  label: REDDIT_TEXT.fieldLabel,
  on: REDDIT_TEXT.optionOn,
  off: REDDIT_TEXT.optionOff,
  saving: REDDIT_TEXT.saving,
  failed: REDDIT_TEXT.failed,
  restoring: REDDIT_TEXT.restoring,
} as const;

function ArchiveFillRow({
  view,
  changed,
}: Readonly<{ view: RedditSettings; changed: (view: RedditSettings) => void }>) {
  return (
    <div className={SETTING_FORM}>
      <SavedToggle
        id="reddit-archive"
        text={ARCHIVE_TEXT}
        value={view.archiveFill}
        help={REDDIT_TEXT.help}
        save={saveArchiveFill}
        changed={changed}
      />
    </div>
  );
}

export function RedditSection({
  archive,
  account,
}: Readonly<{
  archive: Loaded<RedditSettings> | undefined;
  account: Loaded<RedditAccountView> | undefined;
}>) {
  const [pick, setPick] = useState<boolean>();

  const picked = useCallback((view: RedditSettings) => {
    setPick(view.archiveFill);
  }, []);

  return (
    <SettingsSection
      id="reddit"
      help={REDDIT_ACCOUNT_TEXT.help}
      pending={archive === undefined || account === undefined}
    >
      <ArchiveFillPickContext value={pick}>
        <LoadedPart
          initial={account}
          loadFailed={REDDIT_ACCOUNT_TEXT.loadFailed}
          exception={redditException}
          Form={RedditAccountForm}
        />
      </ArchiveFillPickContext>
      <LoadedPart
        initial={archive}
        loadFailed={REDDIT_TEXT.loadFailed}
        after={picked}
        Form={ArchiveFillRow}
      />
    </SettingsSection>
  );
}
