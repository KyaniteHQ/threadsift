import { Suspense, useLayoutEffect, useMemo } from "react";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { isOwnerOnlyPath } from "./pages.ts";
import { LIBRARY_PATH, usePath } from "./routing.ts";
import { Screen } from "./Screen.tsx";
import { isLibraryScreen, screenOf, screenTitle } from "./screens.ts";
import { ShareContext, useShareHandoff } from "./share-handoff.ts";
import { useArrival } from "./use-arrival.ts";
import { useRoot } from "./use-root.ts";
import type { Look } from "./use-root.ts";
import { useSessionView } from "./use-session-view.ts";

export function App({ settings }: Readonly<{ settings: Look["settings"] }>) {
  const { path, navigate, replace, openItem, leave, closeItem } = usePath();

  const { view, database, ...session } = useSessionView();

  const ownerDatabase = view.state === "signed-in" ? view.database : null;
  const { ref, attributes, ...look } = useRoot(closeItem, settings, path, ownerDatabase);

  const route = useMemo(
    () => ({ path, openId: itemIdOf(path), navigate, replace, openItem, leave }),
    [path, navigate, replace, openItem, leave],
  );

  const visitor = database?.viewer === "visitor";

  useLayoutEffect(() => {
    if (visitor && isOwnerOnlyPath(path)) replace(LIBRARY_PATH);
  }, [path, replace, visitor]);
  const screen = screenOf(view, path);
  const title = useMemo(() => <title>{screenTitle(screen.name)}</title>, [screen.name]);
  const arrived = useArrival(screen.name);
  const handoff = useShareHandoff();

  return (
    <div
      ref={ref}
      className="app"
      {...attributes}
      data-reader={look.reader}
      data-demo={visitor || undefined}
    >
      <ShareContext value={handoff}>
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
      </ShareContext>
    </div>
  );
}
