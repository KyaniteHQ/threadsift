import { xException } from "../base/setting-exceptions.ts";
import { X_TEXT } from "../base/x-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { SettingException } from "./LoadedSection.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import type { useXSettings } from "./use-x-settings.ts";
import { XForms } from "./XForms.tsx";

export function XSection({
  x,
  patch,
  refreshReader,
  reload,
}: Readonly<ReturnType<typeof useXSettings>>) {
  return (
    <SettingsSection id="x-posts" help={X_TEXT.help} pending={x === undefined}>
      {x?.kind === "ready" ? (
        <>
          <SettingException exception={xException(x.view.spend)} />
          <XForms view={x.view} patch={patch} refreshReader={refreshReader} reload={reload} />
        </>
      ) : (
        <Alert text={X_TEXT.loadFailed} />
      )}
    </SettingsSection>
  );
}
