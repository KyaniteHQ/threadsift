import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { ANNOUNCE_SETTLE_MS, Announcement } from "./Announcement.tsx";
import { useSettingShown } from "./setting-context.ts";
import { useAfter } from "./use-form.ts";

interface Message {
  readonly text: string;
  readonly phase: string;
  readonly press: number;
  readonly failed: boolean;
  readonly id: number;
  readonly delay: number;
}

interface Sequence {
  readonly text: string;
  readonly press: number;
  readonly surface: HTMLElement | null;
  readonly serial: number;
  readonly pending: ReadonlyArray<Message>;
  readonly spoken: Message | null;
}

function advance(
  sequence: Sequence,
  text: string,
  press: number,
  phase: string,
  failed: boolean,
  delay: number,
  surface: HTMLElement | null,
): Sequence {
  let { pending } = sequence;
  const serial = sequence.serial + 1;
  if (text !== "" && (sequence.text !== text || sequence.press !== press)) {
    const last = pending.at(-1);
    const replace = last?.phase === phase && last.press === press;
    const message = { text, phase, press, failed, delay, id: replace ? last.id : serial };
    pending = [...(replace ? pending.slice(0, -1) : pending), message];
  }
  return {
    text,
    press,
    surface,
    serial,
    pending: text === "" && press === 0 ? [] : pending,
    spoken:
      sequence.surface === surface &&
      text !== "" &&
      !(sequence.press !== press && sequence.spoken?.text === text)
        ? sequence.spoken
        : null,
  };
}

interface SequenceProps {
  text: string;
  phase: string;
  press?: number;
  failed?: boolean;
  surface?: HTMLElement | null;
  delay?: number;
  children?: (announced: boolean) => ReactNode;
}

function useSpoken({
  text,
  phase,
  press = 0,
  failed = false,
  surface = null,
  delay = ANNOUNCE_SETTLE_MS,
}: Readonly<SequenceProps>): Message | null {
  const [sequence, setSequence] = useState<Sequence>(() => ({
    text,
    press,
    surface,
    serial: 0,
    pending: [],
    spoken: null,
  }));
  const shown = useSettingShown();
  if (sequence.text !== text || sequence.press !== press || sequence.surface !== surface) {
    setSequence(advance(sequence, text, press, phase, failed, delay, surface));
  } else if (!shown && (sequence.pending.length > 0 || sequence.spoken !== null)) {
    setSequence({ ...sequence, pending: [], spoken: null });
  }

  const nextId = sequence.pending[0]?.id;
  const repeats = sequence.spoken !== null && sequence.pending[0]?.text === sequence.spoken.text;
  const speak = useCallback(() => {
    setSequence((held) => {
      const next = held.pending[0];
      if (!next || next.id !== nextId || held.surface !== surface) return held;
      if (repeats) return { ...held, spoken: null };
      return { ...held, spoken: next, pending: held.pending.slice(1) };
    });
  }, [nextId, repeats, surface]);
  useAfter(nextId !== undefined, sequence.pending[0]?.delay ?? ANNOUNCE_SETTLE_MS, speak);

  return sequence.spoken;
}

export function SequencedAnnouncement({ children, ...props }: Readonly<SequenceProps>) {
  const { text, surface = null } = props;
  const spoken = useSpoken(props);
  const region = (
    <Announcement
      text={spoken?.text ?? ""}
      failed={spoken?.failed ?? false}
      messageId={spoken?.id}
    />
  );
  return (
    <>
      {children?.(spoken !== null && spoken.text === text)}
      {surface === null ? region : createPortal(region, surface)}
    </>
  );
}
