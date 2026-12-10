import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ChangeEvent, Dispatch, SetStateAction, SubmitEvent } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { SaveTarget } from "./api.ts";
import { faceOf } from "./paste-card.ts";
import type { Shown } from "./paste-card.ts";
import { ShareContext } from "./share-handoff.ts";
import type { NoticeKey } from "./text.ts";
import { useCardRetry, useOpenShown } from "./use-card-actions.ts";
import type { CardOrigin } from "./use-card-actions.ts";
import { useFocusOnMount, useGuard } from "./use-form.ts";
import { useShownCard } from "./use-shown-card.ts";

export type SaveOutcome =
  | {
      readonly kind: "item";
      readonly itemId: number;
      readonly known: boolean;
      readonly refreshed: boolean;
    }
  | { readonly kind: "notice"; readonly notice: NoticeKey };

export type Save = (target: SaveTarget) => Promise<SaveOutcome>;

export type PasteRequest = SaveTarget & { readonly seq: number };

export interface PasteQueue {
  readonly next: PasteRequest | null;
  readonly taken: (seq: number) => void;
}

type Origin = Readonly<{ kind: "field" | "queue" }> | CardOrigin;

const FAILED: SaveOutcome = { kind: "notice", notice: "failed" };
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

export async function attempt(save: Save, target: SaveTarget): Promise<SaveOutcome> {
  try {
    return await save(target);
  } catch {
    return FAILED;
  }
}

function shownOf(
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
        known: outcome.known,
        refreshed:
          outcome.refreshed ||
          (outcome.known && target.kind === "paste" && origin.kind !== "field"),
        url,
        seq,
      }
    : {
        kind: "notice",
        key: outcome.notice,
        retry: origin.kind === "field" ? null : target,
        url,
        seq,
      };
}

type SaveInputs = Readonly<{
  save: Save;
  setValue: Dispatch<SetStateAction<string>>;
  setShown: (shown: Shown | null) => void;
  focusField: () => void;
  release: () => void;
  open: (id: number) => void;
}>;

function useSaveValue({ save, setValue, setShown, focusField, release, open }: SaveInputs) {
  const sequence = useRef(0);

  return useCallback(
    async (target: SaveTarget, origin: Origin) => {
      const { url } = target;
      if (origin.kind !== "sheet-card") setShown(null);
      const outcome = url === "" ? EMPTY : await attempt(save, target);

      if (outcome.kind === "item") {
        setValue((current) => (current.trim() === url ? "" : current));
        release();
      }

      sequence.current += 1;
      setShown(
        shownOf(
          outcome,
          origin,
          target,
          origin.kind === "sheet-card" ? origin.seq : sequence.current,
        ),
      );

      if (origin.kind === "field" && outcome.kind === "item" && outcome.known) {
        open(outcome.itemId);
      } else if (origin.kind === "field" || origin.kind === "card") {
        focusField();
      }
    },
    [focusField, open, release, save, setShown, setValue],
  );
}

function useCloseWhenGone(
  shown: Readonly<Shown> | null,
  items: ReadonlyArray<Item>,
  close: () => void,
): void {
  const gone = shown?.kind === "item" && !items.some((each) => each.id === shown.itemId);

  useEffect(() => {
    if (gone) close();
  }, [close, gone]);
}

function useCloseCard({
  shown,
  items,
  setShown,
  focusField,
  host,
  release,
}: Readonly<{
  shown: Readonly<Shown> | null;
  items: ReadonlyArray<Item>;
  setShown: (shown: Shown | null) => void;
  focusField: () => void;
  host: HTMLElement;
  release: () => void;
}>) {
  const close = useCallback(() => {
    setShown(null);
    release();
  }, [release, setShown]);

  const dismiss = useCallback(() => {
    close();
    const sheet = host.closest("dialog:modal");
    if (sheet === null) focusField();
    else sheet.querySelector<HTMLElement>(".rd-back")?.focus({ preventScroll: true });
  }, [close, focusField, host]);

  useCloseWhenGone(shown, items, close);

  return { close, dismiss };
}

export type PasteOptions = Readonly<{
  save: Save;
  focusOnMount: boolean;
  items: ReadonlyArray<Item>;
  queue: PasteQueue;
  open: (id: number) => void;
}>;

function usePasteSaving({
  value,
  shown,
  queue: { next, taken },
  host,
  ...inputs
}: Readonly<
  SaveInputs & {
    value: string;
    shown: Readonly<Shown> | null;
    queue: PasteQueue;
    host: HTMLElement;
  }
>) {
  const saveValue = useSaveValue(inputs);
  const { busy: saving, guard } = useGuard();

  const submit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      const url = value.trim();

      if (url !== "") {
        guard(() => saveValue({ kind: "paste", url }, { kind: "field" }));
      } else if (!saving) {
        void saveValue({ kind: "paste", url }, { kind: "field" });
      }
    },
    [guard, saveValue, saving, value],
  );

  const retry = useCardRetry(shown, host, guard, saveValue);

  const run = useEffectEvent((target: SaveTarget) => {
    guard(() => saveValue(target, { kind: "queue" }));
  });

  useEffect(() => {
    if (next !== null && !saving) {
      taken(next.seq);
      run(next);
    }
  }, [next, saving, taken]);

  return { saving, submit, retry };
}

export function usePaste(
  { save, focusOnMount, items, queue, open }: PasteOptions,
  host: HTMLElement,
) {
  const handoff = useContext(ShareContext);
  const { release } = handoff;
  const { shown, show: setShown, prefill } = useShownCard(handoff, items);
  const [value, setValue] = useState(prefill);
  const field = useRef<HTMLInputElement>(null);

  const focusField = useCallback(() => {
    field.current?.focus();
  }, []);

  useFocusOnMount(field, focusOnMount);

  const card = { shown, setShown, host, focusField, release };
  const { saving, submit, retry } = usePasteSaving({ ...card, value, queue, save, setValue, open });
  const { close, dismiss } = useCloseCard({ ...card, items });

  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setValue(event.target.value);
      setShown(null);
      release();
    },
    [release, setShown],
  );

  const face = shown === null ? null : faceOf(shown, items);
  const openShown = useOpenShown(shown, close, open, host);

  return { field, value, shown, face, saving, change, close, dismiss, submit, retry, openShown };
}
