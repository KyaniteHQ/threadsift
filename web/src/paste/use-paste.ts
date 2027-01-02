import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import type { RefObject } from "react";

import { isTimeout } from "../../../src/core/contract/deadline.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isItem, pathOf } from "../base/address.ts";
import { MESSAGES } from "../base/messages.ts";
import { useRoute } from "../base/navigate-context.ts";
import { pageAt } from "../base/pages.ts";
import type { NoticeKey } from "../base/text.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import type { ItemChange, SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { WAITING, readAgain } from "../store/queries.ts";
import { useHidden } from "../store/use-hidden.ts";
import { forgetRun } from "./link-runs.ts";
import { offersNewText } from "./paste-card.ts";
import type { Face } from "./paste-card.ts";
import { shownFace } from "./shown-face.ts";
import type { Origin, SetShown, Shown } from "./shown.ts";
import { forgetUnsaved, isLost, tellUnsaved } from "./unsaved-link.ts";
import { useCardRetry, useOpenShown } from "./use-card-actions.ts";
import { useManyLinks } from "./use-many-links.ts";
import { usePasteField } from "./use-paste-field.ts";
import { useShownCard } from "./use-shown-card.ts";

export type SaveOutcome =
  | { readonly kind: "item"; readonly itemId: number; readonly change: ItemChange }
  | { readonly kind: "notice"; readonly notice: NoticeKey };

export type Save = (target: SaveTarget) => Promise<SaveOutcome>;

export type PasteRequest = SaveTarget & { readonly seq: number };

export interface PasteQueue {
  readonly next: PasteRequest | null;
  readonly taken: (seq: number) => void;
}

type ToCard = ((id: number) => void) | null;

const EMPTY: SaveOutcome = { kind: "notice", notice: "empty" };

export function readTargetOf(item: Readonly<Item>): SaveTarget {
  return { kind: "paste", url: item.originalUrl };
}

export function replaceTargetOf({ originalUrl, id }: Readonly<Item>): SaveTarget {
  return { kind: "replace", url: originalUrl, id };
}

export function retryTargetOf(item: Readonly<Item>): SaveTarget | null {
  const { retry, originalUrl, id } = item;

  switch (retry) {
    case null:
      return offersNewText(item) ? replaceTargetOf(item) : null;
    case "digest":
      return { kind: "digest", url: originalUrl, id };
    case "paste":
      return readTargetOf(item);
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
    const outcome = await save(target);

    if (outcome.kind === "item" && target.kind === "paste") keep(outcome.itemId);

    return outcome;
  } catch (error) {
    if (isTimeout(error)) {
      return { kind: "notice", notice: "unanswered" };
    }

    return { kind: "notice", notice: error instanceof TypeError ? "unreachable" : "failed" };
  }
}

export function shownOf(
  outcome: Readonly<SaveOutcome>,
  origin: Origin,
  target: SaveTarget,
  seq: number,
): Shown {
  return outcome.kind === "item"
    ? {
        kind: "item",
        itemId: outcome.itemId,
        change: outcome.change === "known" && origin !== "field" ? "refreshed" : outcome.change,
        url: target.url,
        seq,
      }
    : {
        kind: "notice",
        key: outcome.notice,
        origin,
        target,
        at: Date.now(),
        seq,
      };
}

function wayTo(
  change: ItemChange,
  origin: Origin,
  { open, toCard }: Readonly<Pick<PasteOptions, "open" | "toCard">>,
): ToCard {
  if (change === "added") return toCard;

  return origin === "field" || toCard !== null ? open : null;
}

type SaveInputs = Readonly<
  Pick<PasteOptions, "save" | "open" | "toCard"> & {
    setShown: SetShown;
    numbered: () => number;
    field: RefObject<HTMLInputElement | null>;
    focusField: () => void;
    settled: (sent: ReadonlyArray<string>, notKept: ReadonlyArray<string>) => void;
  }
>;

const placeOf = (address: string): string => (isItem(address) ? "item" : pageAt(pathOf(address)));

function useSaveAgain({ save, settled }: Pick<SaveInputs, "save" | "settled">) {
  const { client, deletions, items, waitingRemovals } = useLibraryStore();

  return useCallback(
    async (target: SaveTarget): Promise<SaveOutcome> => {
      waitingRemovals.keepSaved([target.url]);

      const outcome = await attempt(save, target, deletions.keep);

      if (outcome.kind === "item") settled([target.url], []);
      items.reload();
      readAgain(client, WAITING.queryKey);

      return outcome;
    },
    [client, deletions, items, save, settled, waitingRemovals],
  );
}

function useSaveValue(inputs: SaveInputs) {
  const { save, setShown, numbered, field, focusField, settled, open, toCard } = inputs;
  const { deletions, waitingRemovals } = useLibraryStore();
  const { now, visit } = useRoute();
  const saveAgain = useSaveAgain(inputs);

  return useCallback(
    async (target: SaveTarget, origin: Origin) => {
      const { url } = target;
      const place = placeOf(now().address);
      const closings = MESSAGES.titledClosings();

      setShown(null);
      forgetUnsaved(url);
      waitingRemovals.keepSaved([url]);
      const outcome = url === "" ? EMPTY : await attempt(save, target, deletions.keep);

      if (outcome.kind === "item") settled([url], []);

      const isLeft = field.current === null || placeOf(now().address) !== place;

      if (isLeft && outcome.kind === "notice" && isLost(target, origin, outcome.notice)) {
        if (MESSAGES.titledClosings() === closings) {
          tellUnsaved(url, outcome.notice, () => saveAgain(target));
        }

        return;
      }

      setShown(shownOf(outcome, origin, target, numbered()));

      if (now().visit !== visit) return;

      const way = outcome.kind === "item" ? wayTo(outcome.change, origin, { open, toCard }) : null;

      if (outcome.kind === "item" && way !== null && !deletions.hidden().has(outcome.itemId)) {
        way(outcome.itemId);
      } else if (origin !== "queue") {
        focusField();
      }
    },
    [
      settled,
      deletions,
      field,
      focusField,
      now,
      numbered,
      open,
      save,
      saveAgain,
      setShown,
      toCard,
      visit,
      waitingRemovals,
    ],
  );
}

function useCloseWhenGone(
  shown: Readonly<Shown> | null,
  face: Readonly<Face> | null,
  close: () => void,
): void {
  const gone = shown !== null && face === null;

  useEffect(() => {
    if (gone) close();
  }, [close, gone]);
}

function useCloseCard({
  shown,
  face,
  setShown,
  focusField,
  release,
}: Pick<SaveInputs, "setShown" | "focusField"> &
  Readonly<{
    shown: Readonly<Shown> | null;
    face: Readonly<Face> | null;
    release: () => void;
  }>) {
  const close = useCallback(() => {
    setShown(null);
    release();
  }, [release, setShown]);

  const dismiss = useCallback(() => {
    if (shown?.kind === "many") forgetRun(shown.key);
    close();
    focusField();
  }, [close, focusField, shown]);

  useCloseWhenGone(shown, face, close);

  return { close, dismiss };
}

type PasteOptions = Readonly<{
  save: Save;
  focusOnMount: boolean;
  items: ReadonlyArray<Item>;
  queue: PasteQueue;
  open: (id: number) => void;
  toCard: ToCard;
  landed: () => void;
}>;

function usePasteSaving({
  takeLinks,
  shown,
  queue: { next, taken },
  ...inputs
}: Readonly<
  SaveInputs & {
    takeLinks: () => ReadonlyArray<string>;
    shown: Readonly<Shown> | null;
    queue: PasteQueue;
    landed: () => void;
  }
>) {
  const saveValue = useSaveValue(inputs);
  const { send, stop } = useManyLinks(inputs);
  const { busy: saving, guard } = useGuard();

  const sendAll = useCallback(
    (links: ReadonlyArray<string>) => {
      guard(() => send(links));
    },
    [guard, send],
  );

  const sendFound = useCallback(
    (find: () => Promise<ReadonlyArray<string>>) => {
      guard(async () => {
        const links = await find();

        if (links.length > 0) await send(links);
      });
    },
    [guard, send],
  );

  const submit = useCallback(
    (event: Readonly<Pick<Event, "preventDefault">>) => {
      event.preventDefault();

      if (saving) return;

      const links = takeLinks();
      const [url = ""] = links;

      if (links.length > 1) {
        sendAll(links);
      } else if (url === "") {
        void saveValue({ kind: "paste", url }, "field");
      } else {
        guard(() => saveValue({ kind: "paste", url }, "field"));
      }
    },
    [guard, saveValue, saving, sendAll, takeLinks],
  );

  const retry = useCardRetry(shown, guard, saveValue, send);

  const run = useEffectEvent((target: SaveTarget) => {
    guard(() => saveValue(target, "queue"));
  });

  useEffect(() => {
    if (next !== null && !saving) {
      taken(next.seq);
      run(next);
    }
  }, [next, saving, taken]);

  return { saving, submit, retry, sendFound, stop };
}

export function usePaste({ save, focusOnMount, items, queue, open, toCard, landed }: PasteOptions) {
  const { shown, setShown, numbered, value, setValue, release } = useShownCard(items);
  const hidden = useHidden();
  const face = shownFace(shown, { items, hidden });
  const field = useRef<HTMLInputElement>(null);

  const focusField = useCallback(() => {
    field.current?.focus();
  }, []);

  useFocusOnMount(field, focusOnMount);

  const card = { shown, setShown, field, focusField, release };
  const { settled, takeLinks, ...input } = usePasteField({ ...card, value, setValue, numbered });
  const { stop, ...saving } = usePasteSaving({
    ...card,
    numbered,
    settled,
    takeLinks,
    queue,
    save,
    open,
    toCard,
    landed,
  });
  const { close, dismiss } = useCloseCard({ ...card, face });
  const openShown = useOpenShown(shown, close, open);

  const stopRun = useCallback(() => {
    stop();
    focusField();
  }, [focusField, stop]);

  return {
    ...input,
    ...saving,
    field,
    value,
    shown,
    face,
    close,
    dismiss,
    openShown,
    stop: stopRun,
  };
}
