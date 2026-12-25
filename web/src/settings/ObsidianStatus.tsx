import { useCallback, useEffect, useRef, useState } from "react";

import type { VaultView } from "../../../src/core/contract/vault-contract.ts";
import { obsidianException } from "../base/setting-exceptions.ts";
import { usePolling } from "../base/use-polling.ts";
import { Alert } from "../kit/Alert.tsx";
import { SettingException } from "./LoadedSection.tsx";
import { fetchObsidian } from "./obsidian-api.ts";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";

type FolderView = Extract<VaultView, { mode: "folder" }>;

function useVisibleStatus(refresh: () => Promise<void>, stop: () => void) {
  const status = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = status.current;

    let disposed = false;
    let intersecting = false;
    const update = () => {
      if (disposed) return;
      const active = intersecting && !document.hidden;
      setVisible(active);
      if (active) void refresh();
      else stop();
    };
    const watcher = new IntersectionObserver((entries) => {
      intersecting = entries.at(-1)?.isIntersecting === true;
      update();
    });
    if (node) watcher.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => {
      disposed = true;
      stop();
      watcher.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, stop]);

  usePolling(visible, refresh);
  return status;
}

function useConflicts(view: FolderView) {
  const [observed, setObserved] = useState({ view, conflicts: view.conflicts });
  const conflicts = observed.view === view ? observed.conflicts : view.conflicts;
  const pending = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (pending.current || document.hidden) return;
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await fetchObsidian(controller.signal).catch(() => null);
      if (
        !controller.signal.aborted &&
        result?.mode === "folder" &&
        result.folder === view.folder
      ) {
        setObserved({ view, conflicts: result.conflicts });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [view]);

  const stop = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
  }, []);
  const status = useVisibleStatus(refresh, stop);

  return { status, conflicts };
}

function FolderStatus({ view }: Readonly<{ view: FolderView }>) {
  const { status, conflicts } = useConflicts(view);

  return (
    <div ref={status} className="min-h-s1">
      <SettingException exception={obsidianException(view, conflicts)} />
      {conflicts.map((path) => (
        <Alert key={path} text={TEXT.conflict.replace("{path}", () => path)} />
      ))}
    </div>
  );
}

export function ObsidianStatus({ view }: Readonly<{ view: VaultView }>) {
  return view.mode === "folder" ? (
    <FolderStatus key={view.folder} view={view} />
  ) : (
    <SettingException exception={obsidianException(view, [])} />
  );
}
