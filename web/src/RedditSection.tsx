import { useCallback, useMemo, useState } from "react";

import type { RedditSettings } from "../../src/core/contract/reddit-contract.ts";
import { Alert } from "./Alert.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import type { SectionSpec } from "./LoadedSection.tsx";
import { RadioChoice } from "./RadioChoice.tsx";
import { saveRedditSettings } from "./reddit-api.ts";
import { REDDIT_TEXT } from "./reddit-text.ts";
import { ArchiveFillContext, REDDIT_ACCOUNT_SECTION } from "./RedditAccountSection.tsx";
import { SectionList } from "./SectionList.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { linksOf } from "./settings-part.ts";
import type { SectionEntry } from "./settings-part.ts";
import { useSaveOnPick } from "./use-save-on-pick.ts";

const saveArchiveFill = (archiveFill: boolean) => saveRedditSettings({ archiveFill });

const LABEL_ID = "reddit-archive-label";

const NOTE_ID = "reddit-archive-note";

const OPTIONS = [
  { archiveFill: true, id: "on", label: REDDIT_TEXT.optionOn },
  { archiveFill: false, id: "off", label: REDDIT_TEXT.optionOff },
] as const;

function ArchiveFillRow({
  view,
  changed,
}: Readonly<{ view: RedditSettings; changed: (view: RedditSettings) => void }>) {
  const form = useSaveOnPick({
    save: saveArchiveFill,
    changed,
    texts: { failed: REDDIT_TEXT.failed, restoring: REDDIT_TEXT.restoring },
  });

  return (
    <div className="stack" aria-busy={form.busy}>
      <span id={LABEL_ID} className="label">
        {REDDIT_TEXT.fieldLabel}
      </span>
      <div
        role="radiogroup"
        className="st-seg"
        aria-labelledby={LABEL_ID}
        aria-describedby={NOTE_ID}
      >
        {OPTIONS.map((option) => (
          <RadioChoice
            key={option.id}
            id={`reddit-archive-${option.id}`}
            name={LABEL_ID}
            value={option.archiveFill}
            label={option.label}
            checked={view.archiveFill === option.archiveFill}
            busy={form.busy}
            pick={form.pick}
          />
        ))}
      </div>
      <p id={NOTE_ID} className="fld-help">
        {view.archiveFill ? REDDIT_TEXT.stateOn : REDDIT_TEXT.stateOff}
      </p>
      <output>{form.busy ? REDDIT_TEXT.saving : null}</output>
      <Alert text={form.error} />
    </div>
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
  {
    link: { ...REDDIT_SECTION, read: "reddit" },
    draw: ({ loaded, picked }) => (
      <LoadedSection {...REDDIT_SECTION} initial={loaded.reddit} after={picked} />
    ),
  },
  {
    link: { ...REDDIT_ACCOUNT_SECTION, read: "redditAccount" },
    draw: ({ loaded }) => (
      <LoadedSection {...REDDIT_ACCOUNT_SECTION} initial={loaded.redditAccount} />
    ),
  },
];

export const REDDIT_SECTIONS = linksOf(REDDIT_ENTRIES);

export function RedditSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  const { reddit } = loaded;
  const [saved, setArchiveFill] = useState<boolean>();
  const archiveFill = saved ?? (reddit?.kind === "ready" ? reddit.view.archiveFill : null);

  const picked = useCallback((view: RedditSettings) => {
    setArchiveFill(view.archiveFill);
  }, []);

  const state = useMemo(() => ({ loaded, picked }), [loaded, picked]);

  return (
    <ArchiveFillContext value={archiveFill}>
      <SectionList entries={REDDIT_ENTRIES} state={state} />
    </ArchiveFillContext>
  );
}
