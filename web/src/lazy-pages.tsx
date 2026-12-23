import { lazy, use, useEffect } from "react";
import type { ComponentType } from "react";

import type { Settings } from "../../design/system/settings-table.ts";
import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { pathOf } from "./address.ts";
import { narrowAt } from "./bands.ts";
import { once } from "./module-unavailable.ts";
import { PAGE, pageAt } from "./pages.ts";
import { readerPlaceOf } from "./reader-place.ts";

const loadReader = () => import("./Reader.tsx").then((m) => m.Reader);

export type ReaderComponent = Awaited<ReturnType<typeof loadReader>>;

let loadedReader: ReaderComponent | null = null;

const readerChunk = once(() =>
  loadReader().then((reader) => {
    loadedReader = reader;

    return reader;
  }),
);

function preloadPage(path: string): void {
  const load = itemIdOf(path) === null ? PAGE[pageAt(path).name].load : readerChunk;

  load?.().catch(NOTHING);
}

export function preloadLinked({ target }: Readonly<Pick<Event, "target">>): void {
  if (!(target instanceof Element)) return;

  const link = target.closest("a[href]");

  if (link instanceof HTMLAnchorElement && link.origin === window.location.origin) {
    preloadPage(pathOf(link.pathname));
  }
}

function preloadReader(): void {
  readerChunk().catch(NOTHING);
}

export function preloadEntry(path: string, settings: Readonly<Settings>, width: number): void {
  preloadPage(path);

  if (
    path === PAGE.library.path &&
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

export const SettingsPage = page(PAGE.settings.load);

export const ImportPage = page(PAGE.import.load);

export const BotSetupPage = page(PAGE["bot-setup"].load);

export const LogPage = page(PAGE.log.load);

export const ProposalsPage = page(PAGE.proposals.load);

export const TodayPage = page(PAGE.today.load);

export const HighlightsPage = page(PAGE.highlights.load);

export const IndexPage = page(PAGE.index.load);

export const TopicPage = page(PAGE.topic.load);
