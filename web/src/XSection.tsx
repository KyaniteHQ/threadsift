import { useCallback, useState } from "react";

import type { XReaderChoice, XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import { Alert } from "./Alert.tsx";
import { Command } from "./Command.tsx";
import { DescriptionRow } from "./DescriptionRow.tsx";
import type { SectionSpec } from "./LoadedSection.tsx";
import { RadioChoice } from "./RadioChoice.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { useSaveOnPick } from "./use-save-on-pick.ts";
import { fetchXSettings, saveXReader } from "./x-api.ts";
import {
  BOT_STATES,
  READER_HELP,
  READER_LABELS,
  REFUSED_REASONS,
  X_STATES,
  X_TEXT,
} from "./x-text.ts";

const LABEL_ID = "x-reader-label";

const NOTE_ID = "x-reader-note";

function Note({ view }: Readonly<{ view: XSettingsView }>) {
  switch (view.state) {
    case "signed-in":
    case "worker":
      return null;
    case "signed-out":
      return (
        <>
          <p className="fld-help">{X_TEXT.noteSignedOut}</p>
          <Command text={X_TEXT.signInCommand} />
        </>
      );
    case "not-installed":
      return (
        <>
          <p className="fld-help">{X_TEXT.noteNotInstalled}</p>
          <Command text={X_TEXT.installCommand} />
          <Command text={X_TEXT.restartCommand} />
          <Command text={X_TEXT.signInCommand} />
        </>
      );
    case "not-proven":
      return (
        <>
          <p className="fld-help">{X_TEXT.noteNotProven}</p>
          <Command text={X_TEXT.restartCommand} />
        </>
      );
    case "unknown":
      return <p className="fld-help">{X_TEXT.noteUnknown}</p>;
    default: {
      const exhaustive: never = view.state;

      return exhaustive;
    }
  }
}

function shownChoices(view: Readonly<XSettingsView>): readonly XReaderChoice[] {
  const offered = view.choices.filter((reader) => reader !== "x-api" || view.reader === reader);

  return offered.includes(view.reader) ? offered : [...offered, view.reader];
}

function readerHelp(view: Readonly<XSettingsView>): string {
  return view.reader === "auto" && view.api === "saved"
    ? X_TEXT.autoWithApi
    : READER_HELP[view.reader];
}

function ReaderChoice({
  view,
  changed,
}: Readonly<{ view: XSettingsView; changed: (view: XSettingsView) => void }>) {
  const form = useSaveOnPick({
    save: saveXReader,
    changed,
    texts: { failed: X_TEXT.failed, restoring: X_TEXT.failed },
  });

  return (
    <div className="stack" aria-busy={form.busy}>
      <span id={LABEL_ID} className="label">
        {X_TEXT.readerLabel}
      </span>
      <div
        role="radiogroup"
        className="st-seg"
        aria-labelledby={LABEL_ID}
        aria-describedby={NOTE_ID}
      >
        {shownChoices(view).map((reader) => (
          <RadioChoice
            key={reader}
            id={`x-reader-${reader}`}
            name={LABEL_ID}
            value={reader}
            label={READER_LABELS[reader]}
            checked={view.reader === reader}
            busy={form.busy}
            pick={form.pick}
          />
        ))}
      </div>
      <p id={NOTE_ID} className="fld-help">
        {readerHelp(view)}
      </p>
      <output>{form.busy ? X_TEXT.saving : null}</output>
      <Alert text={form.error} />
    </div>
  );
}

function workerNote(view: Readonly<XSettingsView>): string {
  switch (view.reader) {
    case "grok-cli":
      return X_TEXT.noteWorkerCli;
    case "x-api":
      return X_TEXT.noteWorkerApi;
    case "auto":
      return view.api === "saved" ? X_TEXT.noteWorkerWithApi : X_TEXT.noteWorker;
    case "grok-bot":
      return X_TEXT.noteWorker;
    default: {
      const exhaustive: never = view.reader;

      return exhaustive;
    }
  }
}

function CliStates({ view }: Readonly<{ view: XSettingsView }>) {
  if (view.state === "worker") return null;

  return (
    <>
      <DescriptionRow name={X_TEXT.cliLabel} value={X_STATES[view.state]} />
      {view.version === null ? null : (
        <DescriptionRow name={X_TEXT.versionLabel} value={view.version} />
      )}
      {view.refusedUpdate === null ? null : (
        <DescriptionRow name={X_TEXT.refusedLabel} value={view.refusedUpdate.version} />
      )}
    </>
  );
}

function States({ view }: Readonly<{ view: XSettingsView }>) {
  return (
    <dl className="st-states">
      <DescriptionRow name={X_TEXT.botLabel} value={BOT_STATES[view.bot]} />
      <CliStates view={view} />
    </dl>
  );
}

function CliNotes({ view }: Readonly<{ view: XSettingsView }>) {
  if (view.state === "worker") return <p>{workerNote(view)}</p>;

  return (
    <>
      {view.refusedUpdate === null ? null : (
        <p className="fld-help">{REFUSED_REASONS[view.refusedUpdate.reason]}</p>
      )}
      <Note view={view} />
      {view.fetcher === null ? null : <p className="fld-help">{X_TEXT.noteSearch}</p>}
    </>
  );
}

function XRows({
  view,
  changed,
}: Readonly<{ view: XSettingsView; changed: (view: XSettingsView) => void }>) {
  return (
    <>
      <ReaderChoice view={view} changed={changed} />
      <States view={view} />
      <CliNotes view={view} />
    </>
  );
}

export const X_SECTION: SectionSpec<XSettingsView> = {
  id: "x-posts",
  title: X_TEXT.sectionTitle,
  intro: X_TEXT.intro,
  loadFailed: X_TEXT.loadFailed,
  Form: XRows,
};

export function useXRefresh(initial: Loaded<XSettingsView>) {
  const [x, setX] = useState(initial);
  const [version, setVersion] = useState(0);

  const refresh = useCallback(() => {
    void fetchXSettings().then(
      (view) => {
        setX({ kind: "ready", view });
        setVersion((current) => current + 1);

        return null;
      },
      () => null,
    );
  }, []);

  return { x, version, refresh };
}
