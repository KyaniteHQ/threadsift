import { memo, useCallback, useMemo, useState } from "react";
import type { ComponentProps } from "react";

import { settingAt } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { SettingsViewContext } from "../base/setting-context.ts";
import type { Report } from "../base/setting-context.ts";
import { useShell } from "../frame/shell-context.ts";
import { SettingsList } from "./SettingsList.tsx";
import type { Exceptions } from "./SettingsList.tsx";
import { SettingsSections } from "./SettingsSections.tsx";
import { useSettingArrival } from "./use-setting-arrival.ts";

const Sections = memo(SettingsSections);

export function SettingsColumns({
  loaded,
  pending,
  alone,
}: Readonly<ComponentProps<typeof SettingsSections> & { pending: boolean; alone: boolean }>) {
  const { look } = useShell();
  const { address } = useRoute();
  const [exceptions, setExceptions] = useState<Exceptions>({});
  const shownId = settingAt(address) ?? (look.narrow ? null : "look");

  const report = useCallback<Report>((id, exception) => {
    setExceptions((current) =>
      (current[id] ?? null) === exception ? current : { ...current, [id]: exception },
    );
  }, []);

  const view = useMemo(() => ({ shownId, report }), [shownId, report]);

  useSettingArrival();

  return (
    <div className="pg-col st-columns">
      <SettingsList shownId={shownId} exceptions={exceptions} hidden={alone} />
      <main className="min-w-0" aria-busy={pending} hidden={shownId === null}>
        <SettingsViewContext value={view}>
          <Sections loaded={loaded} />
        </SettingsViewContext>
      </main>
    </div>
  );
}
