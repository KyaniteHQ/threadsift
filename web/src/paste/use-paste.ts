import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import type { Dispatch, SetStateAction } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { NoticeKey } from "../base/text.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import type { ItemChange, SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { useHidden } from "../store/use-hidden.ts";
import type { Face } from "./paste-card.ts";
import { shownFace } from "./shown-face.ts";
import type { Origin, Shown } from "./shown.ts";
import { useCardRetry, useOpenShown } from "./use-card-actions.ts";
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

export function retryTargetOf({ retry, originalUrl, id }: Readonly<Item>): SaveTarget | null {
  switch (retry) {
    case null:
      return null;
    case "digest":
      return { kind: "digest", url: originalUrl, id };
    case "paste":
      return { kind: "paste", url: originalUrl };
    default: {
      const exhaustive: never = retry;

      return exhaustive;
    }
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
    if (error instanceof DOMException && error.name === "TimeoutError") {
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
  const { url } = target;
  return outcome.kind === "item"
    ? {
        kind: "item",
        itemId: outcome.itemId,
        change: outcome.change === "known" && origin !== "field" ? "refreshed" : outcome.change,
        url,
        seq,
      }
    : {
        kind: "notice",
        key: outcome.notice,
        origin,
        target,
        url,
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

type SaveInputs = Readonly<{
  save: Save;
  setValue: Dispatch<SetStateAction<string>>;
  setShown: (shown: Shown | null) => void;
  focusField: () => void;
  release: () => void;
  open: (id: number) => void;
  toCard: ToCard;
}>;

function useSaveValue({ save, setValue, setShown, focusField, release, open, toCard }: SaveInputs) {
  const sequence = useRef(0);
  const { deletions } = useLibraryStore();
  const { now, visit } = useRoute();

  return useCallback(
    async (target: SaveTarget, origin: Origin) => {
      const { url } = target;
      setShown(null);
      const outcome = url === "" ? EMPTY : await attempt(save, target, deletions.keep);

      if (outcome.kind === "item") {
        setValue((current) => (current.trim() === url ? "" : current));
        release();
      }

      sequence.current += 1;
      setShown(shownOf(outcome, origin, target, sequence.current));

      if (now().visit !== visit) return;

      const way = outcome.kind === "item" ? wayTo(outcome.change, origin, { open, toCard }) : null;

      if (outcome.kind === "item" && way !== null && !deletions.hidden().has(outcome.itemId)) {
        way(outcome.itemId);
      } else if (origin !== "queue") {
        focusField();
      }
    },
    [deletions, focusField, now, open, release, save, setShown, setValue, toCard, visit],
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
}: Readonly<{
  shown: Readonly<Shown> | null;
  face: Readonly<Face> | null;
  setShown: (shown: Shown | null) => void;
  focusField: () => void;
  release: () => void;
}>) {
  const close = useCallback(() => {
    setShown(null);
    release();
  }, [release, setShown]);

  const dismiss = useCallback(() => {
    close();
    focusField();
  }, [close, focusField]);

  useCloseWhenGone(shown, face, close);

  return { close, dismiss };
}

export type PasteOptions = Readonly<{
  save: Save;
  focusOnMount: boolean;
  items: ReadonlyArray<Item>;
  queue: PasteQueue;
  open: (id: number) => void;
  toCard: ToCard;
}>;

function usePasteSaving({
  value,
  shown,
  queue: { next, taken },
  ...inputs
}: Readonly<
  SaveInputs & {
    value: string;
    shown: Readonly<Shown> | null;
    queue: PasteQueue;
  }
>) {
  const saveValue = useSaveValue(inputs);
  const { busy: saving, guard } = useGuard();

  const submit = useCallback(
    (event: Readonly<Pick<Event, "preventDefault">>) => {
      event.preventDefault();
      const url = value.trim();

      if (url !== "") {
        guard(() => saveValue({ kind: "paste", url }, "field"));
      } else if (!saving) {
        void saveValue({ kind: "paste", url }, "field");
      }
    },
    [guard, saveValue, saving, value],
  );

  const retry = useCardRetry(shown, guard, saveValue);

  const run = useEffectEvent((target: SaveTarget) => {
    guard(() => saveValue(target, "queue"));
  });

  useEffect(() => {
    if (next !== null && !saving) {
      taken(next.seq);
      run(next);
    }
  }, [next, saving, taken]);

  return { saving, submit, retry };
}

export function usePaste({ save, focusOnMount, items, queue, open, toCard }: PasteOptions) {
  const { shown, setShown, value, setValue, release } = useShownCard(items);
  const hidden = useHidden();
  const face = shownFace(shown, { items, hidden });
  const field = useRef<HTMLInputElement>(null);

  const focusField = useCallback(() => {
    field.current?.focus();
  }, []);

  useFocusOnMount(field, focusOnMount);

  const card = { shown, setShown, focusField, release };
  const { saving, submit, retry } = usePasteSaving({
    ...card,
    value,
    queue,
    save,
    setValue,
    open,
    toCard,
  });
  const { close, dismiss } = useCloseCard({ ...card, face });

  const change = useCallback(
    (event: Readonly<{ target: Readonly<{ value: string }> }>) => {
      setValue(event.target.value);
      setShown(null);
      release();
    },
    [release, setShown, setValue],
  );

  const openShown = useOpenShown(shown, close, open);

  return { field, value, shown, face, saving, change, close, dismiss, submit, retry, openShown };
}
