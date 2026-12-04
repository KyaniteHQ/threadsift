import type { XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import { Command } from "./Command.tsx";
import { DescriptionRow } from "./DescriptionRow.tsx";
import { X_API_TEXT as copy } from "./x-api-text.ts";
import { X_STATES, BOT_STATES, X_TEXT, REFUSED_REASONS } from "./x-text.ts";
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

export function States({ view }: Readonly<{ view: XSettingsView }>) {
  return (
    <dl className="st-states">
      <DescriptionRow name={X_TEXT.botLabel} value={BOT_STATES[view.bot]} />
      <CliStates view={view} />
    </dl>
  );
}

export function CliNotes({ view }: Readonly<{ view: XSettingsView }>) {
  if (view.state === "worker") return view.reader === "grok-cli" ? <p>{copy.workerCli}</p> : null;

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
