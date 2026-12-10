import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { LAYOUT } from "../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import { Icon } from "./Icon.tsx";
import { useTooltipGroup } from "./use-tooltip-group.ts";

const ICONS = { list: "rows", grid: "grid" } as const satisfies Record<Settings["layout"], string>;

export function LayoutToggle({
  layout,
  pick,
}: Readonly<{ layout: Settings["layout"]; pick: (key: SettingKey, id: string) => void }>) {
  const name = useId();
  const { tipFor } = useTooltipGroup();

  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      pick(LAYOUT.key, event.target.value);
    },
    [pick],
  );

  return (
    <div role="radiogroup" className="st-seg lay-tg" aria-label={LAYOUT.label}>
      {LAYOUT.options.map((option) => (
        <label
          key={option.id}
          className="st-b lay-b"
          htmlFor={`${name}-${option.id}`}
          {...tipFor(option.id, option.label)}
        >
          <input
            id={`${name}-${option.id}`}
            type="radio"
            className="st-in"
            name={name}
            value={option.id}
            checked={layout === option.id}
            aria-label={option.label}
            onChange={change}
          />
          <Icon name={ICONS[option.id]} className="ic" />
          <span className="lay-w">{option.label}</span>
        </label>
      ))}
    </div>
  );
}
