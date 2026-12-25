import { use, useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { FieldVoiceContext } from "../base/field-voice-context.ts";
import { useAfter } from "../base/use-form.ts";
import { Announcement } from "./Announcement.tsx";
import { ANNOUNCE_SETTLE_MS } from "./use-announcement.ts";

interface Voice {
  readonly said: string;
  readonly next: string | null;
  readonly failed: boolean;
}

const SILENT: Voice = { said: "", next: null, failed: false };

export function FieldAnnouncer({ children }: Readonly<{ children: ReactNode }>) {
  const [voice, setVoice] = useState(SILENT);
  const { next } = voice;

  const announce = useCallback((text: string, failed = false) => {
    setVoice({ said: "", next: text, failed });
  }, []);

  const retract = useCallback((text: string) => {
    setVoice((held) => (held.said === text || held.next === text ? SILENT : held));
  }, []);

  const say = useCallback(() => {
    if (next !== null) setVoice((held) => ({ ...held, said: next, next: null }));
  }, [next]);

  useAfter(next !== null, ANNOUNCE_SETTLE_MS, say);

  const api = useMemo(() => ({ announce, retract }), [announce, retract]);

  return (
    <FieldVoiceContext value={api}>
      {children}
      <Announcement text={voice.said} failed={voice.failed} />
    </FieldVoiceContext>
  );
}

export function useRequiredVoice(missing: boolean, spoken: string | null) {
  const voice = use(FieldVoiceContext);

  useEffect(() => {
    return () => {
      if (missing && spoken !== null && voice !== null) voice.retract(spoken);
    };
  }, [missing, spoken, voice]);

  return useCallback(
    (empty: boolean) => {
      if (empty && !missing && spoken !== null && voice !== null) voice.announce(spoken);
    },
    [missing, spoken, voice],
  );
}
