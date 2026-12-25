import { use, useEffect } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { settingPath } from "./address.ts";
import { MESSAGES } from "./messages.ts";
import { useNavigate } from "./navigate-context.ts";
import { SettingContext } from "./setting-context.ts";
import { SETTINGS_PAGE } from "./settings-text.ts";

export function useHiddenResult(text: string): void {
  const setting = use(SettingContext);
  const navigate = useNavigate();
  const hiddenId = setting === null || setting.shown ? null : setting.id;

  useEffect(() => {
    if (hiddenId === null) return NOTHING;

    const show = () => {
      navigate(settingPath(hiddenId));
    };

    MESSAGES.show(hiddenId, { text, action: { label: SETTINGS_PAGE.show, run: show } });

    return () => {
      MESSAGES.close(hiddenId);
    };
  }, [hiddenId, navigate, text]);
}
