import { useCallback, useMemo, useState } from "react";

import type { RedditSettings } from "../../src/core/contract/reddit-contract.ts";
import { sectionFor } from "./LoadedSection.tsx";
import type { SectionSpec } from "./LoadedSection.tsx";
import { saveRedditSettings } from "./reddit-api.ts";
import { REDDIT_TEXT } from "./reddit-text.ts";
import { ArchiveFillPickContext, REDDIT_ACCOUNT_SECTION } from "./RedditAccountSection.tsx";
import { SavedToggle } from "./SavedToggle.tsx";
import { SectionList } from "./SectionList.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { linksOf } from "./settings-part.ts";
import type { SectionEntry } from "./settings-part.ts";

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
    <SavedToggle
      id="reddit-archive"
      text={ARCHIVE_TEXT}
      value={view.archiveFill}
      help={view.archiveFill ? REDDIT_TEXT.stateOn : REDDIT_TEXT.stateOff}
      save={saveArchiveFill}
      changed={changed}
    />
  );
}

const REDDIT_SECTION: SectionSpec<RedditSettings> = {
  id: "reddit",
  title: REDDIT_TEXT.sectionTitle,
  intro: REDDIT_TEXT.intro,
  loadFailed: REDDIT_TEXT.loadFailed,
  Form: ArchiveFillRow,
};

interface RedditState {
  readonly loaded: SettingsLoad;
  readonly picked: (view: RedditSettings) => void;
}

const REDDIT_ENTRIES: ReadonlyArray<SectionEntry<RedditState>> = [
  sectionFor("reddit", REDDIT_SECTION, (state) => state.picked),
  sectionFor("redditAccount", REDDIT_ACCOUNT_SECTION),
];

export const REDDIT_SECTIONS = linksOf(REDDIT_ENTRIES);

export function RedditSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  const [pick, setPick] = useState<boolean>();

  const picked = useCallback((view: RedditSettings) => {
    setPick(view.archiveFill);
  }, []);

  const state = useMemo(() => ({ loaded, picked }), [loaded, picked]);

  return (
    <ArchiveFillPickContext value={pick}>
      <SectionList entries={REDDIT_ENTRIES} state={state} />
    </ArchiveFillPickContext>
  );
}
