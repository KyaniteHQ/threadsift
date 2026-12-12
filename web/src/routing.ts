import {
  addTransitionType,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { MouseEvent } from "react";
import { z } from "zod";

import { itemIdOf, itemPath } from "../../src/core/contract/item-path.ts";

export const SCREEN_TRANSITION = "navigation";

export const SETTINGS_PATH = "/settings";
export const AI_SETTINGS_PATH = `${SETTINGS_PATH}#ai`;
export const TOKENS_ID = "tokens";
export const BACKUP_ID = "backup";
export const TOKENS_SETTINGS_PATH = `${SETTINGS_PATH}#${TOKENS_ID}`;
export const BACKUP_SETTINGS_PATH = `${SETTINGS_PATH}#${BACKUP_ID}`;

export const OBSIDIAN_ID = "obsidian";

const OBSIDIAN_ALIAS = "/settings/obsidian";

export const HIGHLIGHTS_PATH = "/highlights";

export const IMPORT_PATH = "/import";

export const BOT_SETUP_PATH = "/bot-setup";

export const INDEX_PATH = "/topics";

export const LOG_PATH = "/log";

export const PROPOSALS_PATH = "/proposals";

export const TODAY_PATH = "/today";

export const RESET_PATH = "/reset";

const OWNER_ONLY_PATHS: ReadonlySet<string> = new Set([
  SETTINGS_PATH,
  IMPORT_PATH,
  BOT_SETUP_PATH,
  TODAY_PATH,
]);

export function isOwnerOnlyPath(path: string): boolean {
  return OWNER_ONLY_PATHS.has(path);
}

export type ItemWrite = "open" | "step";

export interface Route {
  readonly path: string;
  readonly openId: number | null;
  readonly navigate: (to: string) => void;
  readonly replace: (to: string) => void;
  readonly openItem: (id: number, write: ItemWrite) => void;
  readonly leave: () => void;
}

export const LIBRARY_PATH = "/";

const TRAVERSAL_WAIT_MS = 1000;

interface Leaving {
  readonly address: string;
  readonly at: number;
}

function waiting(leaving: Leaving | null): leaving is Leaving {
  return leaving !== null && performance.now() - leaving.at < TRAVERSAL_WAIT_MS;
}

function withoutTrailingSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

function pageOf(pathname: string): string {
  const path = withoutTrailingSlash(pathname);

  return path === OBSIDIAN_ALIAS ? SETTINGS_PATH : path;
}

export function currentPath(): string {
  return pageOf(window.location.pathname);
}

export function onItem(): boolean {
  return itemIdOf(currentPath()) !== null;
}

export function pathOf(to: string): string {
  return pageOf(new URL(to, window.location.origin).pathname);
}

export function sectionOf(to: string): string {
  const { pathname, hash } = new URL(to, window.location.origin);

  return hash === "" && withoutTrailingSlash(pathname) === OBSIDIAN_ALIAS
    ? OBSIDIAN_ID
    : hash.slice(1);
}

export function settleSectionAddress(): void {
  const { pathname, search, hash } = window.location;

  if (withoutTrailingSlash(pathname) === OBSIDIAN_ALIAS) {
    window.history.replaceState(
      window.history.state,
      "",
      `${SETTINGS_PATH}${search}${hash === "" ? `#${OBSIDIAN_ID}` : hash}`,
    );
  }
}

function addressOf(to: string): string {
  const { search, hash } = new URL(to, window.location.origin);

  return `${pathOf(to)}${search}${hash}`;
}

const EntrySchema = z.object({ from: z.string() });

function openedFromLibrary(): boolean {
  const entry = EntrySchema.safeParse(window.history.state);

  return entry.success && entry.data.from === LIBRARY_PATH;
}

function usePopstate(show: (path: string) => void): void {
  useEffect(() => {
    let pending: number | undefined;

    const update = () => {
      window.clearTimeout(pending);
      // React renders a transition that starts inside a popstate event synchronously, which shows a Suspense fallback: https://github.com/react/react/blob/v19.3.1/packages/react-dom-bindings/src/client/ReactFiberConfigDOM.js#L788
      pending = window.setTimeout(() => {
        show(currentPath());
      }, 0);
    };

    window.addEventListener("popstate", update);

    return () => {
      window.clearTimeout(pending);
      window.removeEventListener("popstate", update);
    };
  }, [show]);
}

function useClosing(replace: Route["replace"], setPath: (path: string) => void) {
  const leaving = useRef<Leaving | null>(null);

  const arrive = useCallback(
    (arrived: string) => {
      const wasLeaving = waiting(leaving.current);
      leaving.current = null;

      if (wasLeaving && itemIdOf(arrived) !== null) replace(LIBRARY_PATH);
      else setPath(arrived);
    },
    [replace, setPath],
  );

  const closeItem = useCallback(() => {
    if (onItem()) replace(LIBRARY_PATH);
  }, [replace]);

  const leave = useCallback(() => {
    const pending = leaving.current;

    if (!onItem() || (waiting(pending) && pending.address === window.location.href)) return;

    if (openedFromLibrary()) {
      leaving.current = { address: window.location.href, at: performance.now() };
      window.history.back();
      setPath(LIBRARY_PATH);
    } else {
      replace(LIBRARY_PATH);
    }
  }, [replace, setPath]);

  return { arrive, closeItem, leave };
}

export function usePath() {
  const [path, show] = useState(currentPath);
  const shown = useRef(path);

  useLayoutEffect(() => {
    shown.current = path;
  }, [path]);

  const setPath = useCallback((next: string) => {
    startTransition(() => {
      if ((itemIdOf(shown.current) === null) !== (itemIdOf(next) === null)) {
        addTransitionType(SCREEN_TRANSITION);
      }
      show(next);
    });
  }, []);

  const navigate = useCallback(
    (to: string) => {
      if (addressOf(to) === addressOf(window.location.href)) return;

      window.history.pushState({ from: window.location.pathname }, "", to);
      setPath(pathOf(to));
    },
    [setPath],
  );

  const replace = useCallback(
    (to: string) => {
      window.history.replaceState(window.history.state, "", to);
      setPath(pathOf(to));
    },
    [setPath],
  );

  const openItem = useCallback(
    (id: number, write: ItemWrite) => {
      const unseen = itemIdOf(shown.current) === null;

      if (onItem() && (write === "step" || unseen)) replace(itemPath(id));
      else navigate(itemPath(id));
    },
    [navigate, replace],
  );
  const { arrive, closeItem, leave } = useClosing(replace, setPath);

  usePopstate(arrive);

  return { path, navigate, replace, openItem, leave, closeItem };
}

export function hasModifier({
  metaKey,
  ctrlKey,
  shiftKey,
  altKey,
}: Readonly<Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "shiftKey" | "altKey">>): boolean {
  return metaKey || ctrlKey || shiftKey || altKey;
}

export function useInternalLink(open: () => void) {
  return useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || hasModifier(event)) {
        return;
      }

      event.preventDefault();
      open();
    },
    [open],
  );
}
