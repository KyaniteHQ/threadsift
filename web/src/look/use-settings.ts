import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { loadFaces } from "../../../design/system/font-faces.ts";
import { LOOK_ROWS, THEME } from "../../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../../design/system/settings-table.ts";
import {
  DARK_SCHEME,
  DEFAULTS,
  followsDevice,
  parseStored,
  rootAttributes,
  serialize,
  withChoices,
} from "../../../design/system/settings.ts";
import { knownLook } from "../../../src/core/contract/look-contract.ts";
import { MATCH_SYSTEM_NOTES } from "../base/text.ts";
import { cacheChoices, followLook, readCache } from "./look-storage.ts";
import { useInstanceLook } from "./use-instance-look.ts";

export function storedSettings(): Settings {
  return parseStored(readCache() ?? null);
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
    for (const row of LOOK_ROWS) {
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

    const leaving = new AbortController();
    const { signal } = leaving;

    followLook(changed, signal);
    window.addEventListener("pageshow", onPageShow, { signal });
    changed();

    return () => {
      leaving.abort();
    };
  }, [changed]);
}

function useShownSettings(initial: Settings) {
  const [settings, setSettings] = useState(initial);
  const shown = useRef(initial);

  const show = useCallback((choices: Readonly<Partial<Settings>>) => {
    const next = withChoices(parseStored(readCache() ?? null, shown.current), choices);
    if (serialize(next) === serialize(shown.current)) return;

    shown.current = next;
    setSettings(next);
  }, []);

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

  return { themeNote, dark: attributes[THEME.attribute] === "dark" };
}

export function useSettings(initial: Settings, signedIn: boolean) {
  const { settings, show } = useShownSettings(initial);
  const { themeNote, dark } = usePageLook(settings);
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

  return { ready, dark, settings, unsaved, themeNote, pick, reset };
}
