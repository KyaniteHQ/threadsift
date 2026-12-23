import { memo } from "react";

import { useVisitor } from "./database-context.ts";
import { EmptyResult } from "./EmptyResult.tsx";
import { EmptyState } from "./EmptyState.tsx";
import { hasRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { LoadingItems } from "./ListParts.tsx";
import { LoadedList } from "./ListRows.tsx";
import type { RowProps } from "./ListRows.tsx";
import { DEMO_TEXT, EMPTY_LIST } from "./text.ts";

interface ListBodyProps extends RowProps {
  readonly list: ListState;
  readonly clearAll: () => void;
  readonly clearLabel: string;
  readonly clearable: boolean;
  readonly more: () => void;
}

function NoProvider({ empty }: Readonly<{ empty: boolean }>) {
  return (
    <EmptyState
      heading={empty ? EMPTY_LIST.heading : null}
      line={empty ? EMPTY_LIST.firstRun : EMPTY_LIST.noProvider}
      link="ai-settings"
    />
  );
}

export const ListBody = memo(function ListBody({
  list,
  clearAll,
  clearLabel,
  clearable,
  more,
  ...shared
}: Readonly<ListBodyProps>) {
  const visitor = useVisitor();
  if (list.status === "failed") return null;

  if (list.status === "loading") return <LoadingItems />;

  const exhausted = !hasRows(list);

  if (exhausted && list.counts.total > 0) {
    return (
      <EmptyResult
        filters={list.filters}
        clearAll={clearAll}
        clearLabel={clearLabel}
        clearable={clearable}
      />
    );
  }

  const guidance = visitor || list.counts.providerSaved ? null : <NoProvider empty={exhausted} />;
  if (exhausted) {
    return (
      guidance ?? (
        <EmptyState
          heading={EMPTY_LIST.heading}
          demoLine={DEMO_TEXT.library}
          line={EMPTY_LIST.line}
        />
      )
    );
  }

  return (
    <>
      <LoadedList list={list} more={more} shared={shared} />
      {guidance}
    </>
  );
});
