import { Suspense, useMemo, useState } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import { Icon } from "../kit/Icon.tsx";
import type { Look } from "../look/look.ts";
import { LookPanel } from "../look/LookPanel.tsx";
import { useOpened } from "../store/use-opened.ts";
import { useArrivalCancel } from "./arrival-cancel.ts";
import type { DetailState } from "./detail-state.ts";
import { useTextReady } from "./post-text-module.tsx";
import { BAR_LINK_CLASS, READER_BODY_CLASS } from "./reader-class.ts";
import { OPEN_LABELS } from "./reader-text.ts";
import { ReaderBar } from "./ReaderBar.tsx";
import { ReaderContent } from "./ReaderContent.tsx";
import { ReaderGhost } from "./ReaderGhost.tsx";
import { ReaderHead } from "./ReaderHead.tsx";
import { ReaderMore } from "./ReaderMore.tsx";
import { ReaderNotices } from "./ReaderNotices.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";
import { useItemDetail } from "./use-item-detail.ts";
import type { DetailActions } from "./use-item-detail.ts";

const TEXT_FAILED: DetailState = { status: "failed" };

interface PageProps {
  readonly item: Item;
  readonly controls: ReaderControls;
  readonly state: DetailState;
  readonly actions: DetailActions;
  readonly tryAgain: RetryOpened;
}

type DrawnProps = PageProps & Readonly<{ now: number }>;

function ReaderPage({ item, controls: { announce }, state, actions, now, tryAgain }: DrawnProps) {
  return (
    <article>
      <ReaderHead
        item={item}
        tags={state.status === "ready" ? state.detail.tags : null}
        now={now}
        ready={state.status !== "loading"}
      />
      <div className={READER_BODY_CLASS}>
        <ReaderNotices {...{ item, state, announce, tryAgain }} retry={actions.retry} />
        {state.status === "ready" ? (
          <ReaderContent {...{ item, state, actions, announce, tryAgain, now }} />
        ) : null}
        {state.status === "loading" ? <ReaderGhost /> : null}
      </div>
    </article>
  );
}

function LoadedPage(props: DrawnProps) {
  const { item, state, actions } = props;
  const textReady = useTextReady(state.status === "ready" && drawsMarkdown(state.detail));
  const shown = textReady ? state : TEXT_FAILED;
  const shownActions = useMemo(
    () => (textReady ? actions : { ...actions, retry: reloadPage }),
    [actions, textReady],
  );

  useOpened(shown.status === "ready" ? item : null);

  return <ReaderPage {...props} state={shown} actions={shownActions} />;
}

const LOADING: DetailState = { status: "loading" };

function ReaderMain(props: PageProps) {
  const [now] = useState(Date.now);
  const { item, controls, actions, tryAgain } = props;

  const pending = useMemo(
    () => <ReaderPage {...{ item, controls, actions, tryAgain, now }} state={LOADING} />,
    [actions, controls, item, now, tryAgain],
  );

  return (
    <main aria-busy={props.state.status === "loading"}>
      <Suspense fallback={pending}>
        <LoadedPage {...props} now={now} />
      </Suspense>
    </main>
  );
}

function OriginalLink({ item }: Readonly<{ item: Item }>) {
  const label = OPEN_LABELS[item.source];

  return (
    <a
      className={BAR_LINK_CLASS}
      aria-label={label}
      href={item.originalUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon name="external" />
      <span className="hidden md:inline">{label}</span>
    </a>
  );
}

export function Reader({
  item,
  slot,
  controls,
  look,
  tryAgain,
}: Readonly<{
  item: Item;
  slot: RefObject<HTMLElement | null>;
  controls: ReaderControls;
  look: Look;
  tryAgain: RetryOpened;
}>) {
  useArrivalCancel(slot);

  const { state, actions } = useItemDetail(item, controls.listed);

  return (
    <div data-topic={item.digestTopicColor ?? "none"}>
      <DemoNotice />
      <ReaderBar close={controls.close}>
        <LookPanel look={look} />
        <OriginalLink item={item} />
        <ReaderMore item={item} remove={controls.remove} tryAgain={tryAgain} />
      </ReaderBar>
      <ReaderMain {...{ item, controls, state, actions, tryAgain }} />
    </div>
  );
}

export type ReaderComponent = typeof Reader;
