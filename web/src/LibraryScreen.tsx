import { useMemo } from "react";

import { Announcement } from "./Announcement.tsx";
import {
  BotSetupPage,
  HighlightsPage,
  ImportPage,
  IndexPage,
  LogPage,
  ProposalsPage,
  SettingsPage,
  TodayPage,
  TopicPage,
} from "./lazy-pages.tsx";
import { LibraryStoreContext, useNewLibraryStore } from "./library-store.ts";
import { Library } from "./Library.tsx";
import { ModuleBoundary } from "./ModuleBoundary.tsx";
import { PAGE } from "./pages.ts";
import type { LibraryState } from "./pages.ts";
import type { Route } from "./routing.ts";
import { screenTitle } from "./screens.ts";
import { ShellContext } from "./shell-context.ts";
import type { StartSignOut } from "./shell-context.ts";
import { useAnnouncement } from "./use-announcement.ts";
import type { Look } from "./use-root.ts";

function PageContent({
  screen,
  look,
  arrived,
  route,
}: Readonly<{ screen: LibraryState; look: Look; arrived: boolean; route: Route }>) {
  switch (screen.name) {
    case "settings":
      return <SettingsPage />;
    case "highlights":
      return <HighlightsPage look={look} />;
    case "import":
      return <ImportPage />;
    case "bot-setup":
      return <BotSetupPage />;
    case "index":
      return <IndexPage />;
    case "log":
      return <LogPage />;
    case "proposals":
      return <ProposalsPage />;
    case "today":
      return <TodayPage />;
    case "topic":
      return <TopicPage key={screen.key} topicKey={screen.key} route={route} />;
    case "library":
      return <Library look={look} arrived={arrived} route={route} />;
    default:
      return screen satisfies never;
  }
}

export function LibraryScreen({
  startSignOut,
  ...content
}: Readonly<Parameters<typeof PageContent>[0] & { startSignOut: StartSignOut }>) {
  const { screen, look, route } = content;
  const { path } = route;

  const { name } = screen;
  const { place } = PAGE[name];
  const { announcement, announce } = useAnnouncement();
  const store = useNewLibraryStore();
  const shell = useMemo(
    () => ({ look, screen: name, place, path, startSignOut, announce }),
    [look, name, place, path, startSignOut, announce],
  );

  return (
    <ShellContext value={shell}>
      <LibraryStoreContext value={store}>
        <div className="frame">
          <ModuleBoundary>
            {name === "library" || name === "topic" ? null : <title>{screenTitle(name)}</title>}
            <PageContent {...content} />
          </ModuleBoundary>
          <Announcement {...announcement} />
        </div>
      </LibraryStoreContext>
    </ShellContext>
  );
}
