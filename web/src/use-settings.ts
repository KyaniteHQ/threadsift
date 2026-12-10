import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { FONT_FACES, loadFaces, prepareFont } from "../../design/system/font-faces.ts";
import { SETTINGS, THEME } from "../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import {
  DARK_SCHEME,
  STORAGE_KEY,
  PAGE_SETTINGS,
  choose,
  choiceValues,
  followsDevice,
  parseStored,
  readStored,
  resetLook,
  rootAttributes,
  serialize,
} from "../../design/system/settings.ts";
import { knownLook } from "../../src/core/contract/look-contract.ts";
import { READ_DEADLINE_MS } from "./calls.ts";
import { cacheChoices, readCache } from "./look-storage.ts";
import { MATCH_SYSTEM_NOTES } from "./text.ts";
import { useInstanceLook } from "./use-instance-look.ts";
import { useTicket } from "./use-ticket.ts";

export function storedSettings(): Settings {
  return readStored(readCache());
}

function storedChoice(): Settings | null {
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

function useStoredElsewhere(adopt: (next: Settings) => void): void {
  useEffect(() => {
    const adoptStored = (): void => {
      const stored = storedChoice();

      if (stored !== null) adopt(stored);
    };

    const onStorage = ({
      key,
      newValue,
    }: Readonly<Pick<StorageEvent, "key" | "newValue">>): void => {
      const next = key === STORAGE_KEY ? parseStored(newValue) : null;

      if (next !== null) adopt(next);
    };

    const onPageShow = ({ persisted }: Readonly<Pick<PageTransitionEvent, "persisted">>): void => {
      if (persisted) adoptStored();
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    adoptStored();

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [adopt]);
}

function useShownSettings(initial: Settings, onLayoutChange: () => void, cancelPick: () => void) {
  const [settings, setSettings] = useState(initial);
  const shown = useRef(initial);

  const adopt = useCallback(
    (next: Settings) => {
      if (serialize(next) === serialize(shown.current)) return;

      if (next.layout !== shown.current.layout) onLayoutChange();
      if (next.font !== shown.current.font || next.style !== shown.current.style) cancelPick();

      shown.current = next;
      setSettings(next);
    },
    [onLayoutChange, cancelPick],
  );

  const base = useCallback((): Settings => storedChoice() ?? shown.current, []);

  return { settings, adopt, base };
}

export type FontPick =
  | { readonly state: "loading"; readonly font: Settings["font"] }
  | { readonly state: "failed" }
  | null;

function useFontChoice() {
  const ticket = useTicket();
  const [fontPick, setFontPick] = useState<FontPick>(null);
  const cancelPick = useCallback(() => {
    ticket.take();
    setFontPick(null);
  }, [ticket]);

  const pickFont = useCallback(
    async (font: Settings["font"], commit: () => void) => {
      const signal = ticket.take();
      setFontPick({ state: "loading", font });
      const loaded = await prepareFont(font, { deadlineMs: READ_DEADLINE_MS, signal });
      if (signal.aborted) return;
      if (!loaded) {
        setFontPick({ state: "failed" });
        return;
      }
      setFontPick(null);
      commit();
    },
    [ticket],
  );

  return { fontPick, cancelPick, pickFont };
}

function usePageLook(settings: Settings) {
  const isDark = useSyncExternalStore(subscribeToDeviceScheme, deviceIsDark);
  const attributes = useMemo(() => rootAttributes(settings, isDark), [settings, isDark]);
  useEffect(() => {
    void loadFaces(FONT_FACES[settings.font]);
  }, [settings.font]);

  usePageAttributes(attributes);

  const themeNote = followsDevice(THEME, settings.theme)
    ? MATCH_SYSTEM_NOTES[isDark ? "dark" : "light"]
    : null;

  return { themeNote, attributes };
}

function useLookWrites(
  database: string | null,
  base: () => Settings,
  adopt: (settings: Settings) => void,
) {
  const apply = useCallback(
    (values: Readonly<Record<string, string>>) => {
      const next = readStored(JSON.stringify({ ...base(), ...values }));
      cacheChoices(values);
      adopt(next);
    },
    [adopt, base],
  );
  const { save, ready } = useInstanceLook(database, apply);
  const commit = useCallback(
    (key: SettingKey, id: string) => {
      const values = choiceValues(key, id);
      save(knownLook(values));
      apply(values);
    },
    [apply, save],
  );
  return { commit, apply, save, ready };
}

export function useSettings(
  onLayoutChange: () => void,
  initial: Settings,
  database: string | null,
) {
  const { fontPick, cancelPick, pickFont } = useFontChoice();
  const { settings, adopt, base } = useShownSettings(initial, onLayoutChange, cancelPick);
  const { themeNote, attributes } = usePageLook(settings);
  useStoredElsewhere(adopt);

  const { commit, apply, save, ready } = useLookWrites(database, base, adopt);
  const pick = useCallback(
    (key: SettingKey, id: string) => {
      if (key === "font") {
        void pickFont(choose(base(), key, id).font, () => {
          commit(key, id);
        });
      } else {
        if (key === "style") cancelPick();
        commit(key, id);
      }
    },
    [base, cancelPick, commit, pickFont],
  );

  const reset = useCallback(() => {
    cancelPick();
    const next = resetLook(base());
    const values = Object.fromEntries(
      SETTINGS.filter((row) => row.look).map(({ key }) => [key, next[key]]),
    );
    save(knownLook(values));
    apply(values);
  }, [apply, base, cancelPick, save]);

  return { ready, settings, fontPick, themeNote, attributes, pick, reset };
}
