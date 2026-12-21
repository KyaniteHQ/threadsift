import { Alert } from "./Alert.tsx";
import { DescriptionRow } from "./DescriptionRow.tsx";
import { SettingsResult } from "./SettingsForm.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import type { useXSettings } from "./use-x-settings.ts";
import { useXActions } from "./x-api-form.ts";
import type { XControls } from "./x-api-form.ts";
import { BOT_STATES, X_TEXT } from "./x-text.ts";
import { XCheckPanel } from "./XCheckPanel.tsx";
import { XLimitForm } from "./XLimitForm.tsx";
import { ReaderChoice } from "./XReaderChoice.tsx";
import { XTokenForm } from "./XTokenForm.tsx";

function XRows(props: Readonly<Omit<XControls, "run" | "running">>) {
  const { view, patch, reload } = props;
  const { flow, run, running, pick } = useXActions(patch, reload);
  const controls = { ...props, run, running };
  return (
    <>
      <ReaderChoice view={view} busy={running !== null} pick={pick} />
      <SettingsResult
        outcome={flow.kind === "done" && flow.action === "reader" ? flow.outcome : null}
      />
      <XLimitForm {...controls} />
      <SettingsResult
        outcome={flow.kind === "done" && flow.action === "limits" ? flow.outcome : null}
      />
      <XCheckPanel {...controls} />
      <SettingsResult
        outcome={flow.kind === "done" && flow.action === "check" ? flow.outcome : null}
      />
      <XTokenForm {...controls} />
      <SettingsResult
        outcome={
          flow.kind === "done" &&
          flow.action !== "limits" &&
          flow.action !== "reader" &&
          flow.action !== "check"
            ? flow.outcome
            : null
        }
      />
      <dl className="st-states">
        <DescriptionRow name={X_TEXT.botLabel} value={BOT_STATES[view.bot]} />
      </dl>
    </>
  );
}

export const X_SECTION = { id: "x-posts", title: X_TEXT.sectionTitle };

export function XSection({
  x,
  patch,
  refreshReader,
  reload,
}: Readonly<ReturnType<typeof useXSettings>>) {
  return (
    <SettingsSection {...X_SECTION} intro={X_TEXT.intro} pending={x === undefined}>
      {x?.kind === "ready" ? (
        <XRows view={x.view} patch={patch} refreshReader={refreshReader} reload={reload} />
      ) : (
        <Alert text={X_TEXT.loadFailed} />
      )}
    </SettingsSection>
  );
}
