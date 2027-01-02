import { Suspense, useMemo } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useToday } from "../base/today.ts";
import { useVisitor } from "../data/database-context.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import type { PanelState } from "../kit/use-panel.ts";
import type { Look } from "../look/look.ts";
import { useArrivalCancel } from "./arrival-cancel.ts";
import type { DetailState } from "./detail-state.ts";
import { holdsMine } from "./reader-sections.ts";
import { ReaderBar } from "./ReaderBar.tsx";
import { ReaderBody } from "./ReaderBody.tsx";
import { ReaderHead, ReaderLoading } from "./ReaderColumn.tsx";
import { useContents } from "./use-contents.ts";
import type { ContentsList } from "./use-contents.ts";
import { useFocusMoved } from "./use-focus-moved.ts";
import { useItemDetail } from "./use-item-detail.ts";
import type { DetailActions } from "./use-item-detail.ts";

function ReaderPending({
  item,
  now,
  titleId,
  focusTitle,
  tryAgain,
}: Readonly<{
  item: Item;
  now: number;
  titleId: string;
  focusTitle: boolean;
  tryAgain: RetryOpened;
}>) {
  return (
    <>
      <ReaderHead
        item={item}
        detail={null}
        now={now}
        titleId={titleId}
        focusTitle={focusTitle}
        loading
        tryAgain={tryAgain}
      />
      <div className="rd-state">
        <ReaderLoading />
      </div>
    </>
  );
}

function ReaderCol({
  item,
  controls,
  state,
  actions,
  contents,
  titleId,
  tryAgain,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  state: DetailState;
  actions: DetailActions;
  contents: ContentsList;
  titleId: string;
  tryAgain: RetryOpened;
}>) {
  const now = useToday();
  const moved = useFocusMoved();
  const focusTitle = !moved;

  const pending = useMemo(
    () => <ReaderPending {...{ item, now, titleId, focusTitle, tryAgain }} />,
    [focusTitle, item, now, titleId, tryAgain],
  );

  return (
    <div className="rd-col">
      <Suspense fallback={pending}>
        <ReaderBody
          {...{ item, state, actions, contents, now, titleId, focusTitle, tryAgain }}
          announce={controls.announce}
        />
      </Suspense>
    </div>
  );
}

export function Reader({
  item,
  slot,
  controls,
  look,
  titleId,
  panel,
  tryAgain,
}: Readonly<{
  item: Item;
  slot: RefObject<HTMLElement | null>;
  controls: ReaderControls;
  look: Look;
  titleId: string;
  panel: PanelState;
  tryAgain: RetryOpened;
}>) {
  useArrivalCancel(slot);

  const { state, actions } = useItemDetail(item, controls.listed);
  const contents = useContents(item, state, !look.medium);
  const visitor = useVisitor();
  const topic = item.digestTopicColor ?? "none";

  return (
    <main className="reader" aria-labelledby={titleId} data-topic={topic}>
      <DemoNotice />
      <ReaderBar
        item={item}
        controls={controls}
        look={look}
        panel={panel}
        listsComments={contents.listsComments}
        toMine={look.medium && holdsMine(state, visitor)}
      />
      <ReaderCol
        item={item}
        controls={controls}
        state={state}
        actions={actions}
        contents={contents}
        titleId={titleId}
        tryAgain={tryAgain}
      />
    </main>
  );
}

export type ReaderComponent = typeof Reader;
