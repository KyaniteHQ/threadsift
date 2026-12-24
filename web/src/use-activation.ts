import { useCallback, useEffect, useRef, useState } from "react";

import { holdActivation } from "./held-activation.ts";
import { activateWhenSaved } from "./reset-retry.ts";
import { useSubmit } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

export type Activation = "ready" | "sending" | "waiting" | "unconfirmed" | "changed" | "expired";

type Ended = Activation | "done" | "stopped";

function activationAfter(kind: string): Activation {
  if (kind === "reset-expired") return "expired";

  return kind === "owner-key-changed" ? "changed" : "unconfirmed";
}

function useHeldActivation(holds: boolean, settle: () => Promise<boolean>) {
  const hold = useRef<ReturnType<typeof holdActivation> | null>(null);

  useEffect(() => {
    const mine = holdActivation();

    hold.current = mine;

    return () => {
      mine.release();
    };
  }, []);

  useEffect(() => {
    hold.current?.arm(holds, settle);
  }, [holds, settle]);
}

function useSingleFlight(run: () => Promise<Ended>) {
  const running = useRef<Promise<Ended> | null>(null);
  const start = useCallback(() => {
    running.current ??= run().finally(() => {
      running.current = null;
    });

    return running.current;
  }, [run]);
  const joins = useCallback(() => running.current !== null, []);

  return { start, joins };
}

export function useActivation(value: string, done: () => void, patient: boolean, saved: boolean) {
  const ticket = useTicket();
  const [activation, setActivation] = useState<Activation>("ready");
  const activate = useCallback(async (): Promise<Ended> => {
    const signal = ticket.take();
    setActivation("sending");
    const result = await activateWhenSaved({
      key: value,
      signal,
      patient,
      waiting: () => {
        setActivation("waiting");
      },
    });

    if (result === "stopped" || signal.aborted) return "stopped";

    if (result.kind === "ok") {
      done();
      return "done";
    }

    const ended = activationAfter(result.kind);

    setActivation(ended);

    return ended;
  }, [done, patient, ticket, value]);
  const { start, joins } = useSingleFlight(activate);
  const blocked = activation === "changed" || activation === "expired";
  const press = useCallback(async () => {
    await start();
  }, [start]);
  const settle = useCallback(async () => {
    const joined = joins();
    const first = await start();

    if (first === "unconfirmed" && joined) return (await start()) === "done";

    return first === "done";
  }, [joins, start]);
  const holds =
    saved && (activation === "sending" || activation === "waiting" || activation === "unconfirmed");

  useHeldActivation(holds, settle);

  return { activation, blocked, onSubmit: useSubmit(press, blocked || !saved).onSubmit };
}
