import type { ReactNode } from "react";

import type { SettingId } from "../base/address.ts";
import { FieldVoiceContext, useVoiceWhile } from "../base/field-voice-context.ts";
import { SettingContext, useSettingOf } from "../base/setting-context.ts";
import { SETTING_TITLES } from "../base/settings-text.ts";
import { HelpTip } from "../kit/HelpTip.tsx";
import { headingId } from "../look/setting-ids.ts";
import { PageGhost } from "./PageGhost.tsx";

export function SettingsSection({
  id,
  help,
  pending = false,
  children,
}: Readonly<{ id: SettingId; help?: string | undefined; pending?: boolean; children: ReactNode }>) {
  const setting = useSettingOf(id);
  const voice = useVoiceWhile(setting.shown);
  const title = SETTING_TITLES[id];

  return (
    <SettingContext value={setting}>
      <FieldVoiceContext value={voice}>
        <section
          id={id}
          hidden={!setting.shown}
          aria-labelledby={headingId(id)}
          aria-busy={pending}
        >
          <div className="mb-s4 flex min-h-target items-center">
            <h2
              id={headingId(id)}
              className="m-0 font-display text-h2 leading-heading font-heading tracking-heading focus:outline-none"
              tabIndex={-1}
            >
              {title}
            </h2>
            {help === undefined ? null : <HelpTip name={title} text={help} />}
          </div>
          <div className="flex flex-col gap-s6">{pending ? <PageGhost /> : children}</div>
        </section>
      </FieldVoiceContext>
    </SettingContext>
  );
}
