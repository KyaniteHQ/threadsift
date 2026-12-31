import { useCallback, useEffect, useId, useRef } from "react";
import type { Ref } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useFlow } from "../base/use-flow.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import { Alert } from "./Alert.tsx";
import { DANGER_BUTTON_CLASS, PLAIN_BUTTON_CLASS, TEXT_BUTTON_CLASS } from "./button-class.ts";
import { CLOSED, reduceConfirm } from "./confirm-flow.ts";

type Action = () => Promise<void | "done" | "changed">;

function useConfirmation(act: Action) {
  const [flow, send] = useFlow(reduceConfirm, CLOSED);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLFieldSetElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (flow.kind === "closed" && restoreFocus.current) {
      trigger.current?.focus();
      restoreFocus.current = false;
    }
  }, [flow.kind]);
  const ask = useCallback(() => {
    send({ kind: "ask" });
  }, [send]);
  const cancel = useCallback(() => {
    if (send({ kind: "cancel" })) restoreFocus.current = true;
  }, [send]);
  const confirm = useCallback(() => {
    if (!send({ kind: "confirm" })) return;
    act().then(
      (result) => send({ kind: result === "changed" ? "changed" : "done" }),
      () => send({ kind: "refuse" }),
    );
  }, [act, send]);
  useEscape(cancel, group, flow.kind === "asking" || flow.kind === "failed");
  useFocusOnMount(cancelButton, flow.kind === "asking");
  const pending = flow.kind === "pending";

  return { flow, cancelButton, trigger, group, ask, cancel, confirm, pending };
}

interface Texts {
  readonly label: string;
  readonly question: string;
  readonly busyLabel: string;
  readonly failure: string;
}

export function Answers({
  label,
  busyLabel,
  pending,
  cancel,
  confirm,
  cancelButton,
}: Pick<Texts, "label" | "busyLabel"> &
  Readonly<{
    pending: boolean;
    cancel: () => void;
    confirm?: () => void;
    cancelButton?: Ref<HTMLButtonElement>;
  }>) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type={confirm === undefined ? "submit" : "button"}
        className={DANGER_BUTTON_CLASS}
        aria-disabled={pending || undefined}
        onClick={confirm}
      >
        {pending ? busyLabel : label}
      </button>
      <button
        ref={cancelButton}
        type="button"
        className={PLAIN_BUTTON_CLASS}
        aria-disabled={pending || undefined}
        onClick={cancel}
      >
        {SETTINGS.cancel}
      </button>
    </div>
  );
}

export function ConfirmAction({
  label,
  about,
  question,
  busyLabel,
  failure,
  act,
}: Texts & { readonly act: Action; readonly about?: string }) {
  const title = useId();
  const { flow, cancelButton, trigger, group, ask, cancel, confirm, pending } =
    useConfirmation(act);

  if (flow.kind === "closed") {
    return (
      <button
        ref={trigger}
        type="button"
        id={`${title}-ask`}
        className={TEXT_BUTTON_CLASS}
        aria-labelledby={about === undefined ? undefined : `${title}-ask ${about}`}
        onClick={ask}
      >
        {label}
      </button>
    );
  }

  return (
    <fieldset
      ref={group}
      className="grid min-w-0 basis-full gap-2 pt-1 pb-2"
      aria-labelledby={title}
      aria-busy={pending}
    >
      <p id={title} className="text-body">
        {question}
      </p>
      <Answers
        label={label}
        busyLabel={busyLabel}
        pending={pending}
        cancel={cancel}
        confirm={confirm}
        cancelButton={cancelButton}
      />
      <Alert text={flow.kind === "failed" ? failure : null} />
    </fieldset>
  );
}
