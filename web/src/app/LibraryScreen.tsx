import { useMemo } from "react";

import { PAGE } from "../base/pages.ts";
import type { LibraryState } from "../base/pages.ts";
import type { Route } from "../base/routing.ts";
import { screenTitle } from "../frame/screens.ts";
import type { SignOutOwner } from "../frame/shell-context.ts";
import { Announcement } from "../kit/Announcement.tsx";
import { useAnnouncement } from "../kit/use-announcement.ts";
import type { Look } from "../look/look.ts";
import {
  BotSetupPage,
  HighlightsPage,
  ImportPage,
  IndexPage,
  LogPage,
  ProposalsPage,
  SettingsPage,
  TopicPage,
} from "./lazy-pages.tsx";
import { Library } from "./Library.tsx";
import { LibraryProviders } from "./LibraryProviders.tsx";
import { ModuleBoundary } from "./ModuleBoundary.tsx";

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
    case "topic":
      return <TopicPage key={screen.key} topicKey={screen.key} route={route} />;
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

  const { name } = screen;
  const { place } = PAGE[name];
  const { announcement, announce } = useAnnouncement();
  const shell = useMemo(
    () => ({ look, screen: name, place, path, signOut, announce }),
    [look, name, place, path, signOut, announce],
  );

  return (
    <LibraryProviders shell={shell}>
      <div className="frame">
        <ModuleBoundary path={path}>
          {name === "library" || name === "topic" ? null : <title>{screenTitle(name)}</title>}
          <PageContent {...content} />
        </ModuleBoundary>
        <Announcement {...announcement} />
      </div>
    </LibraryProviders>
  );
}
