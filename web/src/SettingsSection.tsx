import type { ReactNode } from "react";

import type { SettingId } from "./address.ts";
import { FieldVoiceContext, useVoiceWhile } from "./field-voice-context.ts";
import { HelpTip } from "./HelpTip.tsx";
import { PageGhost } from "./PageGhost.tsx";
import { SettingContext, useSettingOf } from "./setting-context.ts";
import { headingId } from "./setting-ids.ts";
import { SETTING_TITLES } from "./settings-text.ts";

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
