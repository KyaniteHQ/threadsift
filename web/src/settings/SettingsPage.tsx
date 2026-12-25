import { settingAt, SETTINGS_PATH } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { SETTINGS_PAGE } from "../base/settings-text.ts";
import { PageFrame } from "../frame/PageFrame.tsx";
import { useShell } from "../frame/shell-context.ts";
import { Icon } from "../kit/Icon.tsx";
import { RestoreFlowProvider } from "./restore-context.tsx";
import { SettingsColumns } from "./SettingsColumns.tsx";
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
