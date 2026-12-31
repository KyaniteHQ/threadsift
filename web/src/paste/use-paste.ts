import { useCallback, useEffect, useEffectEvent, useRef } from "react";

import { isTimeout } from "../../../src/core/contract/deadline.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { NoticeKey } from "../base/text.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import type { ItemChange, SaveResult, SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { isWaiting } from "./shown.ts";
import type { Origin, SetShown } from "./shown.ts";
import { useManyLinks } from "./use-many-links.ts";
import { usePasteField } from "./use-paste-field.ts";
import { usePrefill } from "./use-prefill.ts";

export type SaveOutcome =
  | { readonly kind: "item"; readonly itemId: number; readonly change: ItemChange }
  | { readonly kind: "notice"; readonly notice: NoticeKey };

export type Save = (target: SaveTarget) => Promise<SaveResult>;

export type PasteRequest = SaveTarget & { readonly seq: number };

export interface PasteQueue {
  readonly next: PasteRequest | null;
  readonly taken: (seq: number) => void;
}

export function retryTargetOf({ retry, originalUrl, id }: Readonly<Item>): SaveTarget | null {
  switch (retry) {
    case null:
      return null;
    case "digest":
      return { kind: "digest", url: originalUrl, id };
    case "paste":
      return { kind: "paste", url: originalUrl };
    default:
      return retry satisfies never;
  }
}

export async function attempt(
  save: Save,
  target: SaveTarget,
  keep: (id: number) => void,
): Promise<SaveOutcome> {
  try {
    const result = await save(target);

    if (result.kind !== "item") return { kind: "notice", notice: result.kind };

    if (target.kind === "paste") keep(result.item.id);

    return { kind: "item", itemId: result.item.id, change: result.change };
  } catch (error) {
    if (isTimeout(error)) {
      return { kind: "notice", notice: "unanswered" };
    }

    return { kind: "notice", notice: error instanceof TypeError ? "unreachable" : "failed" };
  }
}

type SaveInputs = Readonly<
  Pick<PasteOptions, "save" | "open" | "added"> & {
    setShown: SetShown;
    focusField: () => void;
    settled: (sent: ReadonlyArray<string>, notKept: ReadonlyArray<string>) => void;
  }
>;

function useSaveValue({ save, setShown, focusField, settled, open, added }: SaveInputs) {
  const { deletions } = useLibraryStore();
  const { now, visit } = useRoute();

  return useCallback(
    async (target: SaveTarget, origin: Origin) => {
      setShown(null);
      const outcome = await attempt(save, target, deletions.keep);

      if (outcome.kind === "item" || isWaiting(outcome.notice)) settled([target.url], []);
      if (outcome.kind === "notice") {
        setShown({ kind: "notice", key: outcome.notice, origin, target });
      }

      if (now().visit !== visit || origin === "queue") return;

      focusField();

      if (outcome.kind === "notice") return;

      if (outcome.change === "added") added();
      else if (!deletions.hidden().has(outcome.itemId)) open(outcome.itemId);
    },
    [added, deletions, focusField, now, open, save, setShown, settled, visit],
  );
}

type PasteOptions = Readonly<{
  save: Save;
  focusOnMount: boolean;
  queue: PasteQueue;
  open: (id: number) => void;
  added: () => void;
  landed: () => void;
}>;

export function usePaste({ focusOnMount, queue, ...options }: PasteOptions) {
  const { next, taken } = queue;
  const { shown, setShown, value, setValue, release } = usePrefill();
  const field = useRef<HTMLTextAreaElement>(null);

  const focusField = useCallback(() => {
    field.current?.focus();
  }, []);

  useFocusOnMount(field, focusOnMount);

  const state = { setShown, focusField, release };
  const { links, settled, takeLinks, ...input } = usePasteField({ ...state, value, setValue });
  const saveValue = useSaveValue({ ...options, ...state, settled });
  const { send, stop } = useManyLinks({ ...options, setShown, settled });
  const { busy: saving, guard } = useGuard();

  const sendAll = useCallback(
    (urls: ReadonlyArray<string>) => {
      guard(() => send(urls));
    },
    [guard, send],
  );

  const submit = useCallback(() => {
    if (saving) return;

    const sent = takeLinks();
    const [url] = sent;

    if (sent.length > 1) sendAll(sent);
    else if (url !== undefined) guard(() => saveValue({ kind: "paste", url }, "field"));
  }, [guard, saveValue, saving, sendAll, takeLinks]);

  const retry = useCallback(() => {
    if (shown?.kind === "many") guard(() => send(shown.links, shown.progress));
    else if (shown !== null) guard(() => saveValue(shown.target, shown.origin));
  }, [guard, saveValue, send, shown]);

  const run = useEffectEvent((target: SaveTarget) => {
    guard(() => saveValue(target, "queue"));
  });

  useEffect(() => {
    if (next !== null && !saving) {
      taken(next.seq);
      run(next);
    }
  }, [next, saving, taken]);

  const dismiss = useCallback(() => {
    setShown(null);
    release();
    focusField();
  }, [focusField, release, setShown]);

  const stopRun = useCallback(() => {
    stop();
    focusField();
  }, [focusField, stop]);

  return {
    ...input,
    links,
    field,
    value,
    shown,
    saving,
    submit,
    retry,
    sendAll,
    dismiss,
    stop: stopRun,
  };
}

export type Paste = Readonly<ReturnType<typeof usePaste>>;
