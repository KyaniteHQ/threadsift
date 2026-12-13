import { useMemo, useState } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { BarMode } from "./bar-fit.ts";
import type { Attention } from "./ItemRow.tsx";
import type { Writes } from "./library.ts";
import type { ListState } from "./list-state.ts";
import type { Route } from "./routing.ts";
import { useAnnouncement } from "./use-announcement.ts";
import type { Announcement } from "./use-announcement.ts";
import { useDeletion } from "./use-deletion.ts";
import { useNavigation } from "./use-navigation.ts";
import type { Look } from "./use-root.ts";
import type { LibraryDom } from "./use-step.ts";

export interface ReaderControls {
  readonly mode: BarMode;
  readonly settingsKey: string;
  readonly reloadList: Writes["reloadList"];
  readonly reloadSearch: Writes["reloadSearch"];
  readonly listed: boolean | null;
  readonly titleFocus: number | null;
  readonly progress: Writes["progress"];
  readonly remove: (item: Item) => Promise<void>;
  readonly forget: (id: number) => void;
  readonly announce: (text: string) => void;
  readonly close: () => void;
  readonly hintPlaced: (inBar: boolean) => void;
}

function listedIn(list: Readonly<ListState>, openId: number | null): boolean | null {
  return list.status === "ready" ? list.items.some((item) => item.id === openId) : null;
}

function modeOf(look: Readonly<Look>): ReaderControls["mode"] {
  return look.phone ? "phone" : look.reader;
}

export interface ReaderState {
  readonly open: (id: number) => void;
  readonly close: () => void;
  readonly readerCard: number | null;
  readonly step: (direction: 1 | -1) => void;
  readonly controls: ReaderControls;
  readonly steps: Readonly<{ previous: boolean; next: boolean }>;
  readonly hintInBar: boolean;
  readonly announcement: Announcement;
}

function useControls({
  look,
  navigation: { close, titleFocus },
  writes,
  listed,
  remove,
  announce,
  hintPlaced,
}: Readonly<
  Pick<ReaderControls, "listed" | "remove" | "announce" | "hintPlaced"> & {
    look: Look;
    navigation: Readonly<Pick<ReturnType<typeof useNavigation>, "close" | "titleFocus">>;
    writes: Pick<Writes, "reloadList" | "reloadSearch" | "forget" | "progress">;
  }
>): ReaderControls {
  const { reloadList, reloadSearch, forget, progress } = writes;
  const mode = modeOf(look);
  const settingsKey = JSON.stringify(look.settings);

  return useMemo<ReaderControls>(
    () => ({
      mode,
      settingsKey,
      reloadList,
      reloadSearch,
      listed,
      titleFocus,
      progress,
      remove,
      forget,
      announce,
      close,
      hintPlaced,
    }),
    [
      announce,
      close,
      forget,
      hintPlaced,
      listed,
      mode,
      progress,
      reloadList,
      reloadSearch,
      remove,
      settingsKey,
      titleFocus,
    ],
  );
}

export function useReaderControls({
  list,
  route,
  look,
  attend,
  writes,
  dom,
}: Readonly<{
  list: ListState;
  route: Route;
  look: Look;
  attend: (attention: Attention) => void;
  writes: Writes;
  dom: LibraryDom;
}>): ReaderState {
  const [hintInBar, setHintInBar] = useState(false);
  const { announcement, announce } = useAnnouncement();
  const remove = useDeletion({ route, attend, announce, appOf: dom.appOf, remove: writes.remove });

  const navigation = useNavigation({
    list,
    route,
    attend,
    dom,
    covers: look.reader !== "pane",
  });

  const controls = useControls({
    look,
    navigation,
    remove,
    writes,
    listed: listedIn(list, route.openId),
    announce,
    hintPlaced: setHintInBar,
  });

  return {
    open: navigation.open,
    close: navigation.close,
    readerCard: navigation.readerCard,
    step: navigation.step,
    controls,
    steps: navigation.steps,
    hintInBar,
    announcement,
  };
}
