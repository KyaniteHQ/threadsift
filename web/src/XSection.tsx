import { Alert } from "./Alert.tsx";
import { SettingException } from "./LoadedSection.tsx";
import { xException } from "./setting-exceptions.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import type { useXSettings } from "./use-x-settings.ts";
import { X_TEXT } from "./x-text.ts";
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
