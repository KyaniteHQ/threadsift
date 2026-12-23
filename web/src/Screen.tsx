import { DatabaseContext } from "./database-context.ts";
import type { LibraryDatabase } from "./database-context.ts";
import { DemoNotice } from "./DemoNotice.tsx";
import { FieldAnnouncer } from "./FieldAnnouncer.tsx";
import { LibraryScreen } from "./LibraryScreen.tsx";
import { LoginScreen } from "./LoginScreen.tsx";
import { NavigateContext, RouteContext } from "./navigate-context.ts";
import { ResetScreen } from "./ResetScreen.tsx";
import type { Route } from "./routing.ts";
import { isLibraryScreen } from "./screens.ts";
import type { ScreenState } from "./screens.ts";
import { SetupScreen } from "./SetupScreen.tsx";
import type { StartSignOut } from "./shell-context.ts";
import { Unreachable } from "./Unreachable.tsx";
import type { Look } from "./use-root.ts";

interface SessionActions {
  readonly loginNotice: string | undefined;
  readonly refresh: () => void;
  readonly signedIn: () => void;
  readonly startSignOut: StartSignOut;
}

function ScreenContent({
  screen,
  look,
  arrived,
  session,
  route,
}: Readonly<{
  screen: ScreenState;
  look: Look;
  arrived: boolean;
  session: SessionActions;
  route: Route;
}>) {
  const { refresh, signedIn } = session;

  if (isLibraryScreen(screen)) {
    return (
      <LibraryScreen
        screen={screen}
        look={look}
        arrived={arrived}
        route={route}
        startSignOut={session.startSignOut}
      />
    );
  }

  switch (screen.name) {
    case "setup":
      return <SetupScreen problem={screen.problem} refresh={refresh} signedIn={signedIn} />;
    case "login":
      return (
        <LoginScreen
          signedIn={signedIn}
          notice={session.loginNotice}
          needsOwnerKey={screen.needsOwnerKey}
        />
      );
    case "reset":
      return <ResetScreen way={screen.way} signedIn={signedIn} />;
    case "unreachable":
      return <Unreachable retry={refresh} />;
    case "loading":
      return null;
    default:
      return screen satisfies never;
  }
}

export function Screen({
  database,
  ...props
}: Readonly<Parameters<typeof ScreenContent>[0] & { database: LibraryDatabase | null }>) {
  return (
    <NavigateContext value={props.route.navigate}>
      <RouteContext value={props.route}>
        <DatabaseContext value={database}>
          <DemoNotice />
          <FieldAnnouncer>
            <ScreenContent key={database?.mount} {...props} />
          </FieldAnnouncer>
        </DatabaseContext>
      </RouteContext>
    </NavigateContext>
  );
}
