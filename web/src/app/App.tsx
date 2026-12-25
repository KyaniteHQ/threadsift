import { Suspense, useCallback, useLayoutEffect, useMemo } from "react";

import { LIBRARY_PATH } from "../base/address.ts";
import { isOwnerOnlyPath } from "../base/pages.ts";
import type { RouteState } from "../base/route-state.ts";
import { useRouting } from "../base/routing.ts";
import type { Route } from "../base/routing.ts";
import { isLibraryScreen, screenOf, screenTitle } from "../frame/screens.ts";
import type { Look } from "../look/look.ts";
import { MessageStack } from "./MessageStack.tsx";
import { Screen } from "./Screen.tsx";
import { useArrival } from "./use-arrival.ts";
import { useRoot } from "./use-root.ts";
import { useSessionView } from "./use-session-view.ts";

function useSignedOut({ navigate, renew }: Route) {
  return useCallback(() => {
    navigate(LIBRARY_PATH);
    renew();
  }, [navigate, renew]);
}

export function App({
  entered,
  settings,
}: Readonly<{ entered: RouteState; settings: Look["settings"] }>) {
  const route = useRouting(entered);
  const { path, visit, replace } = route;

  const { view, database, ...session } = useSessionView(route.renew, useSignedOut(route));

  const ownerDatabase = view.state === "signed-in" ? view.database : null;
  const { ref, attributes, ...look } = useRoot(settings, ownerDatabase);

  const visitor = database?.viewer === "visitor";

  useLayoutEffect(() => {
    if (visitor && isOwnerOnlyPath(path)) replace(LIBRARY_PATH, visit);
  }, [path, replace, visit, visitor]);
  const screen = screenOf(view, path);
  const title = useMemo(() => <title>{screenTitle(screen.name)}</title>, [screen.name]);
  const arrived = useArrival(screen.name);

  return (
    <div ref={ref} className="app" {...attributes} data-demo={visitor || undefined}>
      <Suspense fallback={title}>
        {isLibraryScreen(screen) ? null : title}
        <Screen
          screen={screen}
          look={look}
          arrived={arrived}
          session={session}
          route={route}
          database={database}
        />
      </Suspense>
      <MessageStack />
    </div>
  );
}
