import { useCallback, useMemo } from "react";

import { useEarlyDetail } from "./item-detail-early.ts";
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
import { useLibrary } from "./library.ts";
import { LibraryContent, LoadingLibrary } from "./Library.tsx";
import { ModuleBoundary } from "./ModuleBoundary.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import type { Route } from "./routing.ts";
import { TITLES } from "./screens.ts";
import type { SignedInState } from "./screens.ts";
import { ShellContext } from "./shell-context.ts";
import type { Place } from "./shell-context.ts";
import type { LibraryContentProps } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";

function placeOf(screen: SignedInState): Place | null {
  switch (screen.name) {
    case "library":
    case "highlights":
    case "index":
    case "log":
    case "proposals":
    case "today":
      return screen.name;
    case "topic":
      return "index";
    case "settings":
    case "import":
    case "bot-setup":
      return null;
    default:
      return screen satisfies never;
  }
}

function Library(props: Omit<LibraryContentProps, "library">) {
  const library = useLibrary(props.look.settings.sort);
  useEarlyDetail(props.route.openId);
  return props.look.ready ? <LibraryContent {...props} library={library} /> : <LoadingLibrary />;
}

function SignedInContent({
  screen,
  look,
  arrived,
  route,
}: Readonly<{ screen: SignedInState; look: Look; arrived: boolean; route: Route }>) {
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

export function SignedInScreen({
  loggedOut,
  ...content
}: Readonly<Parameters<typeof SignedInContent>[0] & { loggedOut: (notice?: string) => void }>) {
  const { screen, look, route } = content;
  const { navigate, path } = route;

  const signedOut = useCallback(
    (notice?: string) => {
      navigate(LIBRARY_PATH);
      loggedOut(notice);
    },
    [navigate, loggedOut],
  );

  const place = placeOf(screen);
  const { name } = screen;
  const shell = useMemo(
    () => ({ look, screen: name, place, path, signedOut }),
    [look, name, place, path, signedOut],
  );

  return (
    <ShellContext value={shell}>
      <div className="frame">
        <ModuleBoundary>
          {name === "library" || name === "topic" ? null : <title>{TITLES[name]}</title>}
          <SignedInContent {...content} />
        </ModuleBoundary>
      </div>
    </ShellContext>
  );
}
