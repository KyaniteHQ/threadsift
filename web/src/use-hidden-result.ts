import { use, useEffect } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { settingPath } from "./address.ts";
import { useNavigate } from "./navigate-context.ts";
import { SettingContext } from "./setting-context.ts";
import { SETTINGS_PAGE } from "./settings-text.ts";
import { showToast } from "./Toast.tsx";

export function useHiddenResult(text: string): void {
  const setting = use(SettingContext);
  const navigate = useNavigate();
  const hiddenId = setting === null || setting.shown ? null : setting.id;

  useEffect(() => {
    if (hiddenId === null) return NOTHING;

    const show = () => {
      navigate(settingPath(hiddenId));
    };

    return showToast({ text, timeoutMs: 0, action: { label: SETTINGS_PAGE.show, run: show } });
  }, [hiddenId, navigate, text]);
}
