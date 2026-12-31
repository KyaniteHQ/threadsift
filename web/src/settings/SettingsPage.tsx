import { memo } from "react";

import { SETTINGS_PAGE } from "../base/settings-text.ts";
import { ContentPage } from "../frame/ContentPage.tsx";
import { SettingsSections } from "./SettingsSections.tsx";
import { OpenSettingsContext, useOpenSettings } from "./use-open-settings.ts";
import { useSettingsLoad } from "./use-settings-load.ts";

const Sections = memo(SettingsSections);

export function SettingsPage() {
  const { loaded, pending } = useSettingsLoad();

  return (
    <OpenSettingsContext value={useOpenSettings()}>
      <ContentPage title={SETTINGS_PAGE.title} busy={pending}>
        <div className="mt-2">
          <Sections loaded={loaded} />
        </div>
      </ContentPage>
    </OpenSettingsContext>
  );
}
