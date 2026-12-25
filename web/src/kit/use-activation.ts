import { useCallback, useEffect, useRef, useState } from "react";

import { useSubmit } from "../base/use-form.ts";
import { useTicket } from "../base/use-ticket.ts";
import { holdActivation } from "../data/held-activation.ts";
import type { Outcome } from "../data/held-activation.ts";
import { activateWhenSaved } from "../data/reset-retry.ts";

export type Activation = "ready" | "sending" | "waiting" | "unconfirmed" | "changed" | "expired";

type Ended = Activation | "done" | "stopped";

function activationAfter(kind: string): Activation {
  if (kind === "reset-expired") return "expired";

  return kind === "owner-key-changed" ? "changed" : "unconfirmed";
}

function outcomeOf(ended: Ended): Outcome {
  if (ended === "done" || ended === "unconfirmed") return ended;

  return "other";
}

function useHeldActivation(holds: boolean, send: () => Promise<Outcome>, sending: () => boolean) {
  const hold = useRef<ReturnType<typeof holdActivation> | null>(null);

  useEffect(() => {
    const mine = holdActivation();

    hold.current = mine;

    return () => {
      mine.release();
    };
  }, []);

  useEffect(() => {
    hold.current?.arm(holds, send, sending);
  }, [holds, send, sending]);

  return useCallback(() => {
    hold.current?.renew();
  }, []);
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
  const send = useCallback(async () => outcomeOf(await start()), [start]);
  const holds =
    saved && (activation === "sending" || activation === "waiting" || activation === "unconfirmed");
  const renew = useHeldActivation(holds, send, joins);
  const press = useCallback(async () => {
    renew();
    await start();
  }, [renew, start]);

  return { activation, blocked, onSubmit: useSubmit(press, blocked || !saved).onSubmit };
}
