import { Suspense, useCallback, useLayoutEffect, useMemo } from "react";

import { LIBRARY_PATH, isItem } from "./address.ts";
import { isOwnerOnlyPath } from "./pages.ts";
import type { RouteState } from "./route-state.ts";
import { useRouting } from "./routing.ts";
import type { Route } from "./routing.ts";
import { Screen } from "./Screen.tsx";
import { isLibraryScreen, screenOf, screenTitle } from "./screens.ts";
import { useArrival } from "./use-arrival.ts";
import { useRoot } from "./use-root.ts";
import type { Look } from "./use-root.ts";
import { useSessionView } from "./use-session-view.ts";

function useSignedOut({ navigate, renew }: Route) {
  return useCallback(() => {
    navigate(LIBRARY_PATH);
    renew();
  }, [navigate, renew]);
}

function useLayoutHome({ now, replace }: Route) {
  return useCallback(() => {
    const { address, visit } = now();

    if (isItem(address)) replace(LIBRARY_PATH, visit);
  }, [now, replace]);
}

export function App({
  entered,
  settings,
}: Readonly<{ entered: RouteState; settings: Look["settings"] }>) {
  const route = useRouting(entered);
  const { path, visit, replace } = route;

  const { view, database, ...session } = useSessionView(route.renew, useSignedOut(route));

  const ownerDatabase = view.state === "signed-in" ? view.database : null;
  const { ref, attributes, ...look } = useRoot(useLayoutHome(route), settings, path, ownerDatabase);

  const visitor = database?.viewer === "visitor";

  useLayoutEffect(() => {
    if (visitor && isOwnerOnlyPath(path)) replace(LIBRARY_PATH, visit);
  }, [path, replace, visit, visitor]);
  const screen = screenOf(view, path);
  const title = useMemo(() => <title>{screenTitle(screen.name)}</title>, [screen.name]);
  const arrived = useArrival(screen.name);

  return (
    <div
      ref={ref}
      className="app"
      {...attributes}
      data-reader={look.reader}
      data-demo={visitor || undefined}
    >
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
    </div>
  );
}
