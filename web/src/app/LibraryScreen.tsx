import { useMemo } from "react";

import type { PageName } from "../base/pages.ts";
import type { Route } from "../base/routing.ts";
import { screenTitle } from "../frame/screens.ts";
import type { SignOutOwner } from "../frame/shell-context.ts";
import { Announcement } from "../kit/Announcement.tsx";
import { useAnnouncement } from "../kit/use-announcement.ts";
import type { SearchKey } from "../library/use-library-view.ts";
import type { Look } from "../look/look.ts";
import { BotSetupPage, HighlightsPage, SettingsPage } from "./lazy-pages.tsx";
import { Library } from "./Library.tsx";
import { LibraryProviders } from "./LibraryProviders.tsx";
import { ModuleBoundary } from "./ModuleBoundary.tsx";
import { useSearchKey } from "./use-search-key.ts";

function PageContent({
  screen,
  look,
  arrived,
  route,
  searchKey,
}: Readonly<{
  screen: PageName;
  look: Look;
  arrived: boolean;
  route: Route;
  searchKey: SearchKey;
}>) {
  switch (screen) {
    case "settings":
      return <SettingsPage />;
    case "highlights":
      return <HighlightsPage look={look} />;
    case "bot-setup":
      return <BotSetupPage />;
    case "library":
      return <Library look={look} arrived={arrived} route={route} searchKey={searchKey} />;
    default:
      return screen satisfies never;
  }
}

export function LibraryScreen({
  signOut,
  ...content
}: Readonly<Omit<Parameters<typeof PageContent>[0], "searchKey"> & { signOut: SignOutOwner }>) {
  const { screen, look, route } = content;
  const { path } = route;
  const { announcement, announce } = useAnnouncement();
  const searchKey = useSearchKey(route);
  const shell = useMemo(
    () => ({ look, screen, path, signOut, announce }),
    [look, screen, path, signOut, announce],
  );

  return (
    <LibraryProviders shell={shell}>
      <div className="frame">
        <ModuleBoundary path={path}>
          {screen === "library" ? null : <title>{screenTitle(screen)}</title>}
          <PageContent {...content} searchKey={searchKey} />
        </ModuleBoundary>
        <Announcement {...announcement} />
      </div>
    </LibraryProviders>
  );
}
