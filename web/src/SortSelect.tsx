import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { SORT } from "../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../design/system/settings-table.ts";

export function SortSelect({
  sort,
  pick,
}: Readonly<{ sort: Settings["sort"]; pick: (key: SettingKey, id: string) => void }>) {
  const id = useId();

  const change = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      pick(SORT.key, event.target.value);
    },
    [pick],
  );

  return (
    <label className="sort-by" htmlFor={id}>
      <span className="vh">{SORT.label}</span>
      <select id={id} className="fl-sel" value={sort} onChange={change}>
        {SORT.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
