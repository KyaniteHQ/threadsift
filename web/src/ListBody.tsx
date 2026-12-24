import { memo } from "react";

import { useVisitor } from "./database-context.ts";
import { EmptyResult } from "./EmptyResult.tsx";
import { EmptyState } from "./EmptyState.tsx";
import type { RowProps } from "./ItemGroups.tsx";
import { hasRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { LoadingItems } from "./ListParts.tsx";
import { LoadedList } from "./ListRows.tsx";
import { EMPTY_LIST } from "./text.ts";

interface ListBodyProps {
  readonly list: ListState;
  readonly shared: Readonly<RowProps>;
  readonly clearAll: () => void;
  readonly clearLabel: string;
  readonly clearable: boolean;
  readonly more: () => void;
}

export const ListBody = memo(function ListBody({
  list,
  shared,
  clearAll,
  clearLabel,
  clearable,
  more,
}: Readonly<ListBodyProps>) {
  const visitor = useVisitor();

  if (list.status === "failed") return null;

  if (list.status === "loading") return <LoadingItems />;

  if (!hasRows(list)) {
    return (
      <EmptyResult
        filters={list.filters}
        clearAll={clearAll}
        clearLabel={clearLabel}
        clearable={clearable}
      />
    );
  }

  return (
    <>
      <LoadedList list={list} more={more} shared={shared} />
      {visitor || list.counts.providerSaved ? null : (
        <EmptyState line={EMPTY_LIST.noProvider} link="ai-settings" />
      )}
    </>
  );
});
