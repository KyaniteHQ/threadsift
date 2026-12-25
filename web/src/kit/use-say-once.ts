import { useContext, useEffect, useRef } from "react";

import { FieldVoiceContext } from "../base/field-voice-context.ts";

export interface SpokenLine {
  readonly event: string | object;
  readonly text: string;
}

export function useSayOnce(lines: ReadonlyArray<SpokenLine>) {
  const announce = useContext(FieldVoiceContext)?.announce;
  const said = useRef(new Set<string | object>());

  useEffect(() => {
    const fresh = lines.filter(({ event }) => !said.current.has(event));
    if (fresh.length === 0) return;

    for (const { event } of fresh) said.current.add(event);
    announce?.(fresh.map(({ text }) => text).join(" "));
  }, [announce, lines]);
}
