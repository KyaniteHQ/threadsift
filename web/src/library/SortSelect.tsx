import { useCallback } from "react";

import { SORT } from "../../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../../design/system/settings-table.ts";
import { PlainSelect } from "../kit/PlainSelect.tsx";

const OPTIONS = SORT.options.map(({ id, label }) => ({ value: id, label }));

export function SortSelect({
  sort,
  labelHidden,
  pick,
}: Readonly<{
  sort: Settings["sort"];
  labelHidden: boolean;
  pick: (key: SettingKey, id: string) => void;
}>) {
  const change = useCallback(
    (next: string) => {
      pick(SORT.key, next);
    },
    [pick],
  );

  return (
    <PlainSelect
      label={SORT.label}
      labelHidden={labelHidden}
      options={OPTIONS}
      value={sort}
      onChange={change}
    />
  );
}
