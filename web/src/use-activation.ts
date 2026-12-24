import { useCallback, useEffect, useRef, useState } from "react";

import { holdActivation } from "./held-activation.ts";
import { activateWhenSaved } from "./reset-retry.ts";
import { useSubmit } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

export type Activation = "ready" | "sending" | "waiting" | "unconfirmed" | "changed" | "expired";

function activationAfter(kind: string): Activation {
  if (kind === "reset-expired") return "expired";

  return kind === "owner-key-changed" ? "changed" : "unconfirmed";
}

function useHeldActivation(activation: Activation, attempt: () => Promise<boolean>) {
  const holds =
    activation === "sending" || activation === "waiting" || activation === "unconfirmed";

  useEffect(() => {
    holdActivation(holds ? attempt : null);

    return () => {
      holdActivation(null);
    };
  }, [holds, attempt]);
}

function useSingleFlight(run: () => Promise<boolean>) {
  const running = useRef<Promise<boolean> | null>(null);

  return useCallback(() => {
    running.current ??= run().finally(() => {
      running.current = null;
    });

    return running.current;
  }, [run]);
}

export function useActivation(value: string, done: () => void, patient: boolean, saved: boolean) {
  const ticket = useTicket();
  const [activation, setActivation] = useState<Activation>("ready");
  const activate = useCallback(async (): Promise<boolean> => {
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

    if (result === "stopped" || signal.aborted) return false;

    if (result.kind === "ok") {
      done();
      return true;
    }

    setActivation(activationAfter(result.kind));

    return false;
  }, [done, patient, ticket, value]);
  const attempt = useSingleFlight(activate);
  const blocked = activation === "changed" || activation === "expired";
  const press = useCallback(async () => {
    await attempt();
  }, [attempt]);

  useHeldActivation(activation, attempt);

  return { activation, blocked, onSubmit: useSubmit(press, blocked || !saved).onSubmit };
}
