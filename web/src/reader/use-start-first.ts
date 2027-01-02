import { useLayoutEffect, useState } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { useArrival } from "./place-arrival.ts";

const LONG_TEXT = 100_000;

const START = 24_000;

const REFERENCE = /^ {0,3}\[[^\]\n]+\]:/mu;

function startOf(text: string): string | null {
  if (text.length < LONG_TEXT || REFERENCE.test(text)) return null;

  const end = text.lastIndexOf("\n\n", START);

  return end === -1 ? null : text.slice(0, end);
}

export function useStartFirst(text: string): string {
  const { waiting } = useArrival();
  const [start, setStart] = useState(() => (waiting() ? null : startOf(text)));

  useLayoutEffect(() => {
    if (start === null) return NOTHING;

    let drawn = 0;
    const frame = requestAnimationFrame(() => {
      drawn = window.setTimeout(setStart, 0, null);
    });

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(drawn);
    };
  }, [start]);

  return start ?? text;
}
