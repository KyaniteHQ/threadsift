import type { ComponentProps } from "react";

import { LoginScreen } from "../access/LoginScreen.tsx";
import { ResetScreen } from "../access/ResetScreen.tsx";
import { SetupScreen } from "../access/SetupScreen.tsx";
import { NavigateContext, RouteContext } from "../base/navigate-context.ts";
import { DatabaseContext } from "../data/database-context.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import { isLibraryScreen } from "../frame/screens.ts";
import type { ScreenState } from "../frame/screens.ts";
import { Unreachable } from "../frame/Unreachable.tsx";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import { FieldAnnouncer } from "../kit/FieldAnnouncer.tsx";
import { LibraryScreen } from "./LibraryScreen.tsx";
import type { useSessionView } from "./use-session-view.ts";

type SessionActions = Readonly<
  Pick<ReturnType<typeof useSessionView>, "loginNotice" | "refresh" | "signedIn" | "signOut">
>;

function ScreenContent({
  screen,
  look,
  arrived,
  session,
  route,
}: Pick<ComponentProps<typeof LibraryScreen>, "look" | "arrived" | "route"> &
  Readonly<{ screen: ScreenState; session: SessionActions }>) {
  const { refresh, signedIn } = session;

  if (isLibraryScreen(screen)) {
    return (
      <LibraryScreen
        screen={screen}
        look={look}
        arrived={arrived}
        route={route}
        signOut={session.signOut}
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
