import { useCallback, useState } from "react";
import { createPortal } from "react-dom";

import { ANNOUNCE_SETTLE_MS, Announcement } from "./Announcement.tsx";
import { useAfter } from "./use-form.ts";

interface Message {
  readonly text: string;
  readonly phase: string;
  readonly failed: boolean;
}

interface Sequence {
  readonly latest: string;
  readonly surface: HTMLElement | null;
  readonly pending: readonly Message[];
  readonly spoken: Message | null;
}

function enqueue(pending: readonly Message[], message: Message): readonly Message[] {
  if (pending.at(-1)?.phase === message.phase) return [...pending.slice(0, -1), message];

  return [...pending, message];
}

export function SequencedAnnouncement({
  text,
  phase,
  failed = false,
  surface = null,
}: Readonly<{ text: string; phase: string; failed?: boolean; surface?: HTMLElement | null }>) {
  const [sequence, setSequence] = useState<Sequence>({
    latest: text,
    surface,
    pending: [],
    spoken: null,
  });
  if (sequence.latest !== text || sequence.surface !== surface) {
    const changed = sequence.latest !== text && text !== "";
    const pending = changed ? enqueue(sequence.pending, { text, phase, failed }) : sequence.pending;
    setSequence({
      latest: text,
      surface,
      pending: text === "" ? [] : pending,
      spoken: sequence.surface === surface && text !== "" ? sequence.spoken : null,
    });
  }

  const next = sequence.pending[0];
  const speak = useCallback(() => {
    setSequence((held) =>
      held.surface === surface && next !== undefined && held.pending[0] === next
        ? { ...held, spoken: next, pending: held.pending.slice(1) }
        : held,
    );
  }, [next, surface]);
  useAfter(next !== undefined, ANNOUNCE_SETTLE_MS, speak);

  const region = (
    <Announcement text={sequence.spoken?.text ?? ""} failed={sequence.spoken?.failed ?? false} />
  );
  return surface === null ? region : createPortal(region, surface);
}
