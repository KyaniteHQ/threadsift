import { useCallback, useEffect, useId, useRef } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useFlow } from "../base/use-flow.ts";
import { useEscape, useFocusOnMount, useGuard } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { ASK, SETTING_ACTIONS } from "../kit/SettingParts.tsx";
import { DANGER_BUTTON, QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { SwapText } from "../kit/SwapText.tsx";
import { CLOSED, reduceConfirm } from "./confirm-flow.ts";

type Action = () => Promise<void | "done" | "changed">;

const READY = () => Promise.resolve();

function useConfirmation(act: Action, prepare: () => Promise<void>) {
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
  const { guard } = useGuard();
  const ask = useCallback(() => {
    guard(async () => {
      await prepare();
      send({ kind: "ask" });
    });
  }, [guard, prepare, send]);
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

function Answers({
  label,
  busyLabel,
  asked,
}: Readonly<
  Pick<Texts, "label" | "busyLabel"> & { asked: Readonly<ReturnType<typeof useConfirmation>> }
>) {
  const { cancelButton, cancel, confirm, pending } = asked;

  return (
    <div className={SETTING_ACTIONS}>
      <button
        type="button"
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
  prepare = READY,
}: Texts & { readonly act: Action; readonly prepare?: () => Promise<void> }) {
  const title = useId();
  const asked = useConfirmation(act, prepare);
  const { flow, trigger, group, ask, pending } = asked;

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
          <Answers label={label} busyLabel={busyLabel} asked={asked} />
          <Alert text={flow.kind === "failed" ? failure : null} />
        </fieldset>
      )}
    </div>
  );
}
