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
import { THEME, type SettingKey, type Settings } from "../../design/system/settings-table.ts";
import {
  DARK_SCHEME,
  STORAGE_KEY,
  PAGE_SETTINGS,
  choose,
  followsDevice,
  parseStored,
  readStored,
  resetLook,
  rootAttributes,
  serialize,
} from "../../design/system/settings.ts";
import { SHARED_LOOK } from "../../src/core/contract/look-contract.ts";
import { READ_DEADLINE_MS } from "./calls.ts";
import { MATCH_SYSTEM_NOTES } from "./text.ts";
import { useInstanceLook } from "./use-instance-look.ts";
import { useTicket } from "./use-ticket.ts";

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storedSettings(): Settings {
  return readStored(readStorage());
}

function storedChoice(): Settings | null {
  return parseStored(readStorage());
}

function writeStorage(text: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, text);
  } catch {}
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

function useCommitChoice(
  base: () => Settings,
  apply: (next: Settings) => void,
  save: (values: Readonly<Record<string, string>>) => void,
) {
  return useCallback(
    (key: SettingKey, id: string) => {
      const next = choose(base(), key, id);
      apply(next);
      const row = SHARED_LOOK.find((setting) => setting.key === key);
      const option = row?.options.find((choice) => choice.id === id);
      if (option) save("writes" in option ? { ...option.writes, [key]: id } : { [key]: id });
    },
    [apply, base, save],
  );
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

  const apply = useCallback(
    (next: Settings) => {
      adopt(next);
      writeStorage(serialize(next));
    },
    [adopt],
  );

  const save = useInstanceLook(database, base, apply);
  const commit = useCommitChoice(base, apply, save);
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
    apply(next);
    save(
      Object.fromEntries(SHARED_LOOK.filter((row) => row.look).map(({ key }) => [key, next[key]])),
    );
  }, [apply, base, cancelPick, save]);

  return { settings, fontPick, themeNote, attributes, pick, reset };
}
