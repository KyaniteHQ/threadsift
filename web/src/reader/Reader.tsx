import { Suspense, useMemo, useState } from "react";
import type { ComponentProps } from "react";

import type { ReaderControls } from "../frame/use-reader-controls.ts";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import { ReaderBar } from "./ReaderBar.tsx";
import { ReaderBody } from "./ReaderBody.tsx";
import { ReaderHead, ReaderLoading } from "./ReaderColumn.tsx";
import { useContents } from "./use-contents.ts";
import { useFocusMoved } from "./use-focus-moved.ts";
import { useItemDetail } from "./use-item-detail.ts";

function ReaderPending({
  item,
  now,
  titleId,
  focusTitle,
  tryAgain,
}: Pick<
  ComponentProps<typeof ReaderHead>,
  "item" | "now" | "titleId" | "focusTitle" | "tryAgain"
>) {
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
  slot,
  controls,
  state,
  actions,
  contents,
  titleId,
  tryAgain,
}: Pick<
  ComponentProps<typeof ReaderBody>,
  "item" | "slot" | "state" | "actions" | "contents" | "titleId" | "tryAgain"
> &
  Readonly<{ controls: ReaderControls }>) {
  const [now] = useState(Date.now);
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
          {...{ item, slot, state, actions, contents, now, titleId, focusTitle, tryAgain }}
          announce={controls.announce}
          progress={controls.progress}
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
}: Pick<ComponentProps<typeof ReaderCol>, "item" | "slot" | "controls" | "titleId" | "tryAgain"> &
  Pick<ComponentProps<typeof ReaderBar>, "look" | "panel">) {
  const { state, actions } = useItemDetail(item, controls);
  const contents = useContents(item, state, !look.wide);
  const topic = item.digestTopicColor ?? "none";

  return (
    <section className="reader" aria-labelledby={titleId} data-topic={topic}>
      <DemoNotice />
      <ReaderBar
        item={item}
        controls={controls}
        look={look}
        panel={panel}
        listsComments={contents.listsComments}
      />
      <ReaderCol
        item={item}
        slot={slot}
        controls={controls}
        state={state}
        actions={actions}
        contents={contents}
        titleId={titleId}
        tryAgain={tryAgain}
      />
    </section>
  );
}

export type ReaderComponent = typeof Reader;
