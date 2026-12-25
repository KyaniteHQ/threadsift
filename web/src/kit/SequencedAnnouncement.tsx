import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import { useSettingShown } from "../base/setting-context.ts";
import { useAfter } from "../base/use-form.ts";
import { Announcement } from "./Announcement.tsx";
import { ANNOUNCE_SETTLE_MS } from "./use-announcement.ts";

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
    serial,
    pending: text === "" && press === 0 ? [] : pending,
    spoken:
      text !== "" && !(sequence.press !== press && sequence.spoken?.text === text)
        ? sequence.spoken
        : null,
  };
}

interface SequenceProps {
  text: string;
  phase: string;
  press?: number;
  failed?: boolean;
  delay?: number;
  children?: (announced: boolean) => ReactNode;
}

function useSpoken({
  text,
  phase,
  press = 0,
  failed = false,
  delay = ANNOUNCE_SETTLE_MS,
}: Readonly<SequenceProps>): Message | null {
  const [sequence, setSequence] = useState<Sequence>(() => ({
    text,
    press,
    serial: 0,
    pending: [],
    spoken: null,
  }));
  const shown = useSettingShown();
  if (sequence.text !== text || sequence.press !== press) {
    setSequence(advance(sequence, text, press, phase, failed, delay));
  } else if (!shown && (sequence.pending.length > 0 || sequence.spoken !== null)) {
    setSequence({ ...sequence, pending: [], spoken: null });
  }

  const nextId = sequence.pending[0]?.id;
  const repeats = sequence.spoken !== null && sequence.pending[0]?.text === sequence.spoken.text;
  const speak = useCallback(() => {
    setSequence((held) => {
      const next = held.pending[0];
      if (!next || next.id !== nextId) return held;
      if (repeats) return { ...held, spoken: null };
      return { ...held, spoken: next, pending: held.pending.slice(1) };
    });
  }, [nextId, repeats]);
  useAfter(nextId !== undefined, sequence.pending[0]?.delay ?? ANNOUNCE_SETTLE_MS, speak);

  return sequence.spoken;
}

export function SequencedAnnouncement({ children, ...props }: Readonly<SequenceProps>) {
  const spoken = useSpoken(props);

  return (
    <>
      {children?.(spoken !== null && spoken.text === props.text)}
      <Announcement
        text={spoken?.text ?? ""}
        failed={spoken?.failed ?? false}
        messageId={spoken?.id}
      />
    </>
  );
}
