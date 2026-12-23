import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { loadFaces } from "../../design/system/font-faces.ts";
import { LOOK_ROWS, THEME } from "../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import {
  DARK_SCHEME,
  DEFAULTS,
  PAGE_SETTINGS,
  followsDevice,
  parseStored,
  rootAttributes,
  serialize,
  withChoices,
} from "../../design/system/settings.ts";
import { knownLook } from "../../src/core/contract/look-contract.ts";
import { cacheChoices, readCache } from "./look-storage.ts";
import { MATCH_SYSTEM_NOTES } from "./text.ts";
import { useInstanceLook } from "./use-instance-look.ts";

export function storedSettings(): Settings {
  return parseStored(readCache());
}

function subscribeToDeviceScheme(notify: () => void): () => void {
  const query = matchMedia(DARK_SCHEME);
  query.addEventListener("change", notify);

  return () => {
    query.removeEventListener("change", notify);
  };
}

function deviceIsDark(): boolean {
  return matchMedia(DARK_SCHEME).matches;
}

function usePageAttributes(attributes: Readonly<Record<string, string>>): void {
  useLayoutEffect(() => {
    for (const row of PAGE_SETTINGS) {
      const value = attributes[row.attribute];

      if (value !== undefined) {
        document.documentElement.setAttribute(row.attribute, value);
      }
    }
  }, [attributes]);
}

function useStoredElsewhere(changed: () => void): void {
  useEffect(() => {
    const onPageShow = ({ persisted }: Readonly<Pick<PageTransitionEvent, "persisted">>): void => {
      if (persisted) changed();
    };

    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", onPageShow);
    changed();

    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [changed]);
}

function useShownSettings(initial: Settings, onLayoutChange: () => void) {
  const [settings, setSettings] = useState(initial);
  const shown = useRef(initial);

  const show = useCallback(
    (choices: Readonly<Partial<Settings>>) => {
      const next = withChoices(parseStored(readCache(), shown.current), choices);
      if (serialize(next) === serialize(shown.current)) return;

      if (next.layout !== shown.current.layout) onLayoutChange();

      shown.current = next;
      setSettings(next);
    },
    [onLayoutChange],
  );

  return { settings, show };
}

function usePageLook(settings: Settings) {
  const isDark = useSyncExternalStore(subscribeToDeviceScheme, deviceIsDark);
  const attributes = useMemo(() => rootAttributes(settings, isDark), [settings, isDark]);
  useEffect(() => {
    void loadFaces(settings.style);
  }, [settings.style]);

  usePageAttributes(attributes);

  const themeNote = followsDevice(THEME, settings.theme)
    ? MATCH_SYSTEM_NOTES[isDark ? "dark" : "light"]
    : null;

  return { themeNote, attributes };
}

export function useSettings(onLayoutChange: () => void, initial: Settings, signedIn: boolean) {
  const { settings, show } = useShownSettings(initial, onLayoutChange);
  const { themeNote, attributes } = usePageLook(settings);
  const { pick: queue, choices, unsaved, ready } = useInstanceLook(signedIn, show);

  useStoredElsewhere(
    useCallback(() => {
      show(choices());
    }, [show, choices]),
  );

  const commit = useCallback(
    (values: Readonly<Record<string, string>>) => {
      queue(knownLook(values));
      cacheChoices(values);
      show({ ...values, ...choices() });
    },
    [queue, choices, show],
  );
  const pick = useCallback(
    (key: SettingKey, id: string) => {
      commit({ [key]: id });
    },
    [commit],
  );
  const reset = useCallback(() => {
    commit(
      Object.fromEntries(
        LOOK_ROWS.filter(({ look }) => look).map(({ key }) => [key, DEFAULTS[key]]),
      ),
    );
  }, [commit]);

  return { ready, settings, unsaved, themeNote, attributes, pick, reset };
}
