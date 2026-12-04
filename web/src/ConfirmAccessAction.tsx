import { useCallback, useEffect, useId, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { CLOSED, reduceDelete } from "./delete-flow.ts";
import { useFlow } from "./use-flow.ts";
import { useEscape, useFocusOnMount } from "./use-form.ts";

type Action = () => Promise<void | "done" | "changed">;

function useConfirmation(act: Action) {
  const [flow, send] = useFlow(reduceDelete, CLOSED);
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
      (result) => send({ kind: result === "changed" ? "changed" : "delete" }),
      () => send({ kind: "refuse" }),
    );
  }, [act, send]);
  useEscape(cancel, group, flow.kind === "asking" || flow.kind === "failed");
  useFocusOnMount(cancelButton, flow.kind === "asking");
  const pending = flow.kind === "pending";

  return { flow, cancelButton, trigger, group, ask, cancel, confirm, pending };
}

export function ConfirmAccessAction({
  label,
  question,
  busyLabel,
  failure,
  act,
}: Readonly<{
  label: string;
  question: string;
  busyLabel: string;
  failure: string;
  act: Action;
}>) {
  const title = useId();
  const { flow, cancelButton, trigger, group, ask, cancel, confirm, pending } =
    useConfirmation(act);
  return (
    <div>
      {flow.kind === "closed" ? (
        <button ref={trigger} type="button" className="btn" onClick={ask}>
          {label}
        </button>
      ) : (
        <fieldset ref={group} className="tok-ask stack" aria-labelledby={title} aria-busy={pending}>
          <p id={title}>{question}</p>
          <Alert text={flow.kind === "failed" ? failure : null} />
          <button
            type="button"
            className="btn btn-danger"
            aria-disabled={pending || undefined}
            onClick={confirm}
          >
            {pending ? busyLabel : label}
          </button>
          <button
            ref={cancelButton}
            type="button"
            className="btn"
            aria-disabled={pending || undefined}
            onClick={cancel}
          >
            {SETTINGS.cancel}
          </button>
        </fieldset>
      )}
    </div>
  );
}
