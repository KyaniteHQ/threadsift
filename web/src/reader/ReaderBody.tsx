import type { Item } from "../../../src/core/contract/item-wire.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { useOpened } from "../store/use-opened.ts";
import type { DetailState } from "./detail-state.ts";
import { useTextCode } from "./post-text-module.tsx";
import { ReaderHead } from "./ReaderColumn.tsx";
import { ReaderContent } from "./ReaderContent.tsx";
import { ReaderNotices } from "./ReaderNotices.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";
import type { ContentsList } from "./use-contents.ts";
import type { DetailActions } from "./use-item-detail.ts";

function useShownState(state: DetailState): DetailState {
  const code = useTextCode();

  return typeof code === "string" && state.status === "ready" && drawsMarkdown(state.detail)
    ? { status: code }
    : state;
}

export function ReaderBody({
  item,
  state,
  actions,
  contents,
  announce,
  now,
  titleId,
  focusTitle,
  tryAgain,
}: Readonly<{
  item: Item;
  state: DetailState;
  actions: DetailActions;
  contents: ContentsList;
  announce: (text: string) => void;
  now: number;
  titleId: string;
  focusTitle: boolean;
  tryAgain: RetryOpened;
}>) {
  const shown = useShownState(state);
  const content = { item, actions, contents, announce, tryAgain, now };

  useOpened(shown.status === "ready" ? item : null);

  return (
    <>
      <ReaderHead
        item={item}
        detail={shown.status === "ready" ? shown.detail : null}
        now={now}
        titleId={titleId}
        focusTitle={focusTitle}
        loading={shown.status === "loading"}
        tryAgain={tryAgain}
      />
      <ReaderNotices
        state={shown}
        retry={shown === state ? actions.retry : reloadPage}
        announce={announce}
      />
      {shown.status === "ready" ? <ReaderContent {...content} state={shown} /> : null}
    </>
  );
}
