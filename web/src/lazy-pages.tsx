import { lazy, use, useEffect } from "react";
import type { ComponentType } from "react";

import type { Settings } from "../../design/system/settings-table.ts";
import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { topicKeyOf } from "../../src/core/contract/topic-path.ts";
import { narrowAt } from "./bands.ts";
import { unavailable } from "./module-unavailable.ts";
import { readerPlaceOf } from "./reader-place.ts";
import {
  BOT_SETUP_PATH,
  HIGHLIGHTS_PATH,
  IMPORT_PATH,
  INDEX_PATH,
  LIBRARY_PATH,
  LOG_PATH,
  PROPOSALS_PATH,
  SETTINGS_PATH,
  TODAY_PATH,
  pathOf,
} from "./routing.ts";

function once<Loaded>(load: () => Promise<Loaded>): () => Promise<Loaded> {
  let loading: Promise<Loaded> | null = null;

  return () => {
    loading ??= load().catch(unavailable);

    return loading;
  };
}

const settingsPage = once(() => import("./SettingsPage.tsx").then((m) => m.SettingsPage));

const importPage = once(() => import("./ImportPage.tsx").then((m) => m.ImportPage));

const botSetupPage = once(() => import("./BotSetupPage.tsx").then((m) => m.BotSetupPage));

const logPage = once(() => import("./LogPage.tsx").then((m) => m.LogPage));

const proposalsPage = once(() => import("./ProposalsPage.tsx").then((m) => m.ProposalsPage));

const todayPage = once(() => import("./TodayPage.tsx").then((m) => m.TodayPage));

const highlightsPage = once(() => import("./HighlightsPage.tsx").then((m) => m.HighlightsPage));

const indexPage = once(() => import("./IndexPage.tsx").then((m) => m.IndexPage));

const topicPage = once(() => import("./TopicPage.tsx").then((m) => m.TopicPage));

const loadReader = () => import("./Reader.tsx").then((m) => m.Reader);

export type ReaderComponent = Awaited<ReturnType<typeof loadReader>>;

let loadedReader: ReaderComponent | null = null;

const readerChunk = once(() =>
  loadReader().then((reader) => {
    loadedReader = reader;

    return reader;
  }),
);

const CHUNKS: ReadonlyArray<
  Readonly<{
    names: (path: string) => boolean;
    load: () => Promise<object>;
  }>
> = [
  { names: (path) => path === SETTINGS_PATH, load: settingsPage },
  { names: (path) => path === IMPORT_PATH, load: importPage },
  { names: (path) => path === BOT_SETUP_PATH, load: botSetupPage },
  { names: (path) => path === LOG_PATH, load: logPage },
  { names: (path) => path === PROPOSALS_PATH, load: proposalsPage },
  { names: (path) => path === TODAY_PATH, load: todayPage },
  { names: (path) => path === HIGHLIGHTS_PATH, load: highlightsPage },
  { names: (path) => path === INDEX_PATH, load: indexPage },
  { names: (path) => topicKeyOf(path) !== null, load: topicPage },
  { names: (path) => itemIdOf(path) !== null, load: readerChunk },
];

function preloadPage(path: string): void {
  CHUNKS.find(({ names }) => names(path))
    ?.load()
    .catch(NOTHING);
}

export function preloadLinked({ target }: Readonly<Pick<Event, "target">>): void {
  if (!(target instanceof Element)) return;

  const link = target.closest("a[href]");

  if (link instanceof HTMLAnchorElement && link.origin === window.location.origin) {
    preloadPage(pathOf(link.href));
  }
}

function preloadReader(): void {
  readerChunk().catch(NOTHING);
}

export function preloadEntry(path: string, settings: Readonly<Settings>, width: number): void {
  preloadPage(path);

  if (
    path === LIBRARY_PATH &&
    readerPlaceOf({ settings, narrow: narrowAt(width), gridAsPage: false }) === "pane"
  ) {
    preloadReader();
  }
}

export function useReaderChunk(openId: number | null, beside: boolean): ReaderComponent | null {
  useEffect(() => {
    if (beside) preloadReader();
  }, [beside]);

  if (openId === null) return null;

  return loadedReader ?? use(readerChunk());
}

function page<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return lazy(() => load().then((component) => ({ default: component })));
}

export const SettingsPage = page(settingsPage);

export const ImportPage = page(importPage);

export const BotSetupPage = page(botSetupPage);

export const LogPage = page(logPage);

export const ProposalsPage = page(proposalsPage);

export const TodayPage = page(todayPage);

export const HighlightsPage = page(highlightsPage);

export const IndexPage = page(indexPage);

export const TopicPage = page(topicPage);
