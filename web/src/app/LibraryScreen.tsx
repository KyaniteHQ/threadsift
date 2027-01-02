import { useMemo, useRef } from "react";

import { settingAt } from "../base/address.ts";
import type { PageName } from "../base/pages.ts";
import type { Route } from "../base/routing.ts";
import { BarsAway } from "../frame/BarsAway.tsx";
import { screenTitle, settingTitle } from "../frame/screens.ts";
import type { SignOutOwner } from "../frame/shell-context.ts";
import { Announcement } from "../kit/Announcement.tsx";
import { useAnnouncement } from "../kit/use-announcement.ts";
import type { Look } from "../look/look.ts";
import { DetailAhead } from "../store/DetailAhead.tsx";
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
}: Readonly<{ screen: PageName; look: Look; arrived: boolean; route: Route }>) {
  switch (screen) {
    case "settings":
      return <SettingsPage />;
    case "highlights":
      return <HighlightsPage look={look} />;
    case "bot-setup":
      return <BotSetupPage />;
    case "library":
      return <Library look={look} arrived={arrived} route={route} />;
    default:
      return screen satisfies never;
  }
}

export function LibraryScreen({
  signOut,
  ...content
}: Readonly<Parameters<typeof PageContent>[0] & { signOut: SignOutOwner }>) {
  const { screen, look, route } = content;
  const { path } = route;
  const { announcement, announce } = useAnnouncement();
  const searchKey = useSearchKey(route);
  const frame = useRef<HTMLDivElement>(null);

  const shell = useMemo(
    () => ({ look, screen, path, signOut, announce, searchKey }),
    [look, screen, path, signOut, announce, searchKey],
  );

  return (
    <LibraryProviders shell={shell}>
      <div ref={frame} className="frame">
        <ModuleBoundary path={path}>
          {screen === "library" ? null : (
            <title>
              {screen === "settings" ? settingTitle(settingAt(path)) : screenTitle(screen)}
            </title>
          )}
          <PageContent {...content} />
        </ModuleBoundary>
        <DetailAhead route={route} />
        <BarsAway key={path} frame={frame} />
        <Announcement {...announcement} />
      </div>
    </LibraryProviders>
  );
}
