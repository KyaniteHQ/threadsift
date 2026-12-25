import { memo } from "react";

import { EMPTY_LIST } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";
import { LoadingItems } from "../frame/ListParts.tsx";
import { EmptyState } from "../kit/EmptyState.tsx";
import { hasRows } from "../store/list-state.ts";
import type { ListState } from "../store/list-state.ts";
import { EmptyResult } from "./EmptyResult.tsx";
import type { RowProps } from "./ItemGroups.tsx";
import { LoadedList } from "./ListRows.tsx";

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
