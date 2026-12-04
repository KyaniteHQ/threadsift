import { useCallback, useId, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { CLOSED, reduceDelete } from "./delete-flow.ts";
import { useFlow } from "./use-flow.ts";
import { useEscape, useFocusOnMount } from "./use-form.ts";

function useConfirmation(act: () => Promise<void>) {
  const [flow, send] = useFlow(reduceDelete, CLOSED);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLFieldSetElement>(null);
  const ask = useCallback(() => {
    send({ kind: "ask" });
  }, [send]);
  const cancel = useCallback(() => {
    if (send({ kind: "cancel" })) trigger.current?.focus();
  }, [send]);
  const confirm = useCallback(() => {
    if (!send({ kind: "confirm" })) return;
    act().then(
      () => send({ kind: "delete" }),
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
  act: () => Promise<void>;
}>) {
  const title = useId();
  const { flow, cancelButton, trigger, group, ask, cancel, confirm, pending } =
    useConfirmation(act);
  return (
    <div>
      <button
        ref={trigger}
        type="button"
        className="btn"
        aria-expanded={flow.kind !== "closed"}
        onClick={ask}
      >
        {label}
      </button>
      {flow.kind === "closed" ? null : (
        <fieldset ref={group} className="tok-ask" aria-labelledby={title} aria-busy={pending}>
          <p id={title}>{question}</p>
          <Alert text={flow.kind === "failed" ? failure : null} />
          <button type="button" className="btn btn-danger" disabled={pending} onClick={confirm}>
            {pending ? busyLabel : label}
          </button>
          <button
            ref={cancelButton}
            type="button"
            className="btn"
            disabled={pending}
            onClick={cancel}
          >
            {SETTINGS.cancel}
          </button>
        </fieldset>
      )}
    </div>
  );
}
