import { useCallback, useEffect, useId, useRef } from "react";
import type { Ref } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useFlow } from "../base/use-flow.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { ASK, SETTING_ACTIONS } from "../kit/SettingParts.tsx";
import { DANGER_BUTTON, QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { SwapText } from "../kit/SwapText.tsx";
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
    <div className={SETTING_ACTIONS}>
      <button
        type={confirm === undefined ? "submit" : "button"}
        className={`${DANGER_BUTTON} swap`}
        aria-disabled={pending || undefined}
        onClick={confirm}
      >
        <SwapText first={label} second={busyLabel} swapped={pending} />
      </button>
      <button
        ref={cancelButton}
        type="button"
        className={QUIET_BUTTON}
        aria-disabled={pending || undefined}
        onClick={cancel}
      >
        {SETTINGS.cancel}
      </button>
    </div>
  );
}

export function ConfirmAccessAction({
  label,
  question,
  busyLabel,
  failure,
  act,
}: Texts & { readonly act: Action }) {
  const title = useId();
  const { flow, cancelButton, trigger, group, ask, cancel, confirm, pending } =
    useConfirmation(act);

  return (
    <div className="max-w-(--settings-form)">
      {flow.kind === "closed" ? (
        <button ref={trigger} type="button" className={QUIET_BUTTON} onClick={ask}>
          {label}
        </button>
      ) : (
        <fieldset ref={group} className={ASK} aria-labelledby={title} aria-busy={pending}>
          <p id={title} className="m-0 text-body">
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
      )}
    </div>
  );
}
