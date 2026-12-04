import { Suspense, useLayoutEffect, useMemo, useState } from "react";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { LIBRARY_PATH, IMPORT_PATH, SETTINGS_PATH, usePath } from "./routing.ts";
import { Screen } from "./Screen.tsx";
import { screenOf, titleOf } from "./screens.ts";
import { ShareContext, useShareHandoff } from "./share-handoff.ts";
import { useArrival } from "./use-arrival.ts";
import { PageNameContext, useDocumentTitle } from "./use-document-title.ts";
import { type Look, useRoot } from "./use-root.ts";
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

  useLayoutEffect(() => {
    if (view.state === "demo" && (path === IMPORT_PATH || path === SETTINGS_PATH))
      replace(LIBRARY_PATH);
  }, [path, replace, view.state]);
  const screen = screenOf(view, path);
  const [name, setName] = useState("");
  useDocumentTitle(titleOf(screen, name));
  const arrived = useArrival(screen.name);
  const handoff = useShareHandoff();

  return (
    <div
      ref={ref}
      className="app"
      {...attributes}
      data-reader={look.reader}
      data-demo={view.state === "demo" || undefined}
    >
      <PageNameContext value={setName}>
        <ShareContext value={handoff}>
          <Suspense fallback={null}>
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
      </PageNameContext>
    </div>
  );
}
