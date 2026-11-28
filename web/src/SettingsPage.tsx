import { SETTINGS } from "./access-text.ts";
import { ObsidianLink } from "./ObsidianLink.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { PageGhost } from "./PageGhost.tsx";
import { SettingsSections } from "./SettingsSections.tsx";
import { useHashTarget } from "./use-hash-target.ts";
import { useSettingsLoad } from "./use-settings-load.ts";

export function SettingsPage() {
  const loaded = useSettingsLoad();

  useHashTarget(loaded !== null);

  return (
    <PageFrame title={SETTINGS.title} column="settings">
      <main className="pg-col" aria-busy={loaded === null}>
        {loaded === null ? (
          <PageGhost />
        ) : (
          <>
            <ObsidianLink />
            <SettingsSections loaded={loaded} />
          </>
        )}
      </main>
    </PageFrame>
  );
}
