import { X_TEXT } from "../base/x-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { NOT_LOADED, xState } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import type { useXSettings } from "./use-x-settings.ts";
import { XForms } from "./XForms.tsx";

export function XSection({
  x,
  patch,
  refreshReader,
  reload,
}: Readonly<ReturnType<typeof useXSettings>>) {
  if (x?.kind !== "ready") {
    return (
      <SettingsSection id="x-posts" state={x === undefined ? null : NOT_LOADED}>
        <Alert text={X_TEXT.loadFailed} />
      </SettingsSection>
    );
  }

  return (
    <SettingsSection id="x-posts" state={xState(x.view)}>
      <XForms view={x.view} patch={patch} refreshReader={refreshReader} reload={reload} />
    </SettingsSection>
  );
}
