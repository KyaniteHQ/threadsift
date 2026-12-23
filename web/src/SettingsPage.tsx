import { settingAt, SETTINGS_PATH } from "./address.ts";
import { Icon } from "./Icon.tsx";
import { useRoute } from "./navigate-context.ts";
import { PageFrame } from "./PageFrame.tsx";
import { RestoreFlowProvider } from "./restore-context.tsx";
import { SETTINGS_PAGE } from "./settings-text.ts";
import { SettingsColumns } from "./SettingsColumns.tsx";
import { useShell } from "./shell-context.ts";
import { useSettingsLoad } from "./use-settings-load.ts";

const TO_LIST = {
  to: SETTINGS_PATH,
  label: (
    <>
      <Icon name="back" className="ic" />
      {SETTINGS_PAGE.title}
    </>
  ),
} as const;

export function SettingsPage() {
  const { look } = useShell();
  const { address } = useRoute();
  const load = useSettingsLoad();
  const alone = look.narrow && settingAt(address) !== null;

  return (
    <RestoreFlowProvider>
      <PageFrame
        title={SETTINGS_PAGE.title}
        column="settings"
        back={alone ? TO_LIST : undefined}
        titleHidden={alone}
      >
        <SettingsColumns {...load} alone={alone} />
      </PageFrame>
    </RestoreFlowProvider>
  );
}
