import { useLayoutEffect, useState } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { useArrival } from "./place-arrival.ts";

const LONG_TEXT = 100_000;

const START = 24_000;

const REFERENCE = /^[ \t>*+\d.)-]*\[[^\]\n]+\]:/mu;

interface Start {
  readonly of: string;
  readonly text: string;
}

function startOf(text: string): Start | null {
  if (text.length < LONG_TEXT || REFERENCE.test(text)) return null;

  const end = text.lastIndexOf("\n\n", START);

  return end === -1 ? null : { of: text, text: text.slice(0, end) };
}

export function useStartFirst(text: string): Readonly<{ shown: string; isWhole: boolean }> {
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

  return start?.of === text
    ? { shown: start.text, isWhole: false }
    : { shown: text, isWhole: true };
}
