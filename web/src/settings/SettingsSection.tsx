import { Collapsible } from "@base-ui/react/collapsible";
import { use, useCallback, useMemo } from "react";
import type { ReactNode } from "react";

import type { SettingId } from "../base/address.ts";
import { FieldVoiceContext, useVoiceWhile } from "../base/field-voice-context.ts";
import { provided } from "../base/provided.ts";
import { SettingContext } from "../base/setting-context.ts";
import { SETTING_TITLES } from "../base/settings-text.ts";
import { GRID_CLASS } from "../frame/layout-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { SMALL_TITLE_CLASS } from "../kit/title-class.ts";
import type { SettingState } from "./setting-state.ts";
import { OpenSettingsContext, triggerId } from "./use-open-settings.ts";

function Header({ id, state }: Readonly<{ id: SettingId; state: SettingState | null }>) {
  const trigger = triggerId(id);

  return (
    <h2>
      <Collapsible.Trigger
        id={trigger}
        className={`group flex min-h-16 w-full flex-wrap items-center gap-x-4 py-3 text-start hover:bg-tint ${GRID_CLASS}`}
      >
        <span id={`${trigger}-name`} className={SMALL_TITLE_CLASS}>
          {SETTING_TITLES[id]}
        </span>
        <span className="flex min-w-0 flex-1 basis-full items-center gap-4 text-meta lg:basis-auto">
          <span className={`min-w-0 flex-1 ${state?.bad === true ? "text-warn" : "text-muted"}`}>
            {state === null ? (
              <span className="block h-4 max-w-field animate-ghost bg-ghost" data-ghost />
            ) : (
              state.says
            )}
          </span>
          <Icon
            name="chevron"
            className="size-5 transition-transform duration-200 group-data-panel-open:rotate-180"
          />
        </span>
      </Collapsible.Trigger>
    </h2>
  );
}

const REGION = <section />;

export function SettingsSection({
  id,
  state,
  pending = state === null,
  children,
}: Readonly<{
  id: SettingId;
  state: SettingState | null;
  pending?: boolean;
  children?: ReactNode;
}>) {
  const { open, toggle } = provided(use(OpenSettingsContext), "SettingsSection");
  const shown = open.includes(id);
  const setting = useMemo(() => ({ id, shown }), [id, shown]);
  const voice = useVoiceWhile(shown);

  const change = useCallback(
    (next: boolean) => {
      toggle(id, next);
    },
    [id, toggle],
  );

  return (
    <SettingContext value={setting}>
      <FieldVoiceContext value={voice}>
        <Collapsible.Root
          open={shown}
          onOpenChange={change}
          className="border-t border-line last:border-b"
        >
          <Header id={id} state={state} />
          <Collapsible.Panel
            hiddenUntilFound
            render={REGION}
            aria-labelledby={`${triggerId(id)}-name`}
          >
            <div className={GRID_CLASS}>
              <div className="grid max-w-form grid-cols-[minmax(0,1fr)] gap-6 pt-2 pb-10 text-body lg:col-start-2">
                {pending ? (
                  <div className="h-16 animate-ghost bg-ghost" aria-hidden="true" />
                ) : (
                  children
                )}
              </div>
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
      </FieldVoiceContext>
    </SettingContext>
  );
}
