import { useMemo } from "react";

import type { PageName } from "../base/pages.ts";
import type { Route } from "../base/routing.ts";
import { screenTitle } from "../frame/screens.ts";
import type { SignOutOwner } from "../frame/shell-context.ts";
import { Announcement } from "../kit/Announcement.tsx";
import { useAnnouncement } from "../kit/use-announcement.ts";
import type { Look } from "../look/look.ts";
import { BotSetupPage, HighlightsPage, ImportPage, LogPage, SettingsPage } from "./lazy-pages.tsx";
import { Library } from "./Library.tsx";
import { LibraryProviders } from "./LibraryProviders.tsx";
import { ModuleBoundary } from "./ModuleBoundary.tsx";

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
    case "import":
      return <ImportPage />;
    case "bot-setup":
      return <BotSetupPage />;
    case "log":
      return <LogPage />;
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
  const shell = useMemo(
    () => ({ look, screen, path, signOut, announce }),
    [look, screen, path, signOut, announce],
  );

  return (
    <LibraryProviders shell={shell}>
      <div className="frame">
        <ModuleBoundary path={path}>
          {screen === "library" ? null : <title>{screenTitle(screen)}</title>}
          <PageContent {...content} />
        </ModuleBoundary>
        <Announcement {...announcement} />
      </div>
    </LibraryProviders>
  );
}
