import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { watchDiagramColors } from "./diagram-colors.ts";
import { DIAGRAM_MAX_LENGTH, DrawAnswerSchema } from "./diagram-messages.ts";
import type { DiagramColors, DrawAnswer, DrawRequest } from "./diagram-messages.ts";

const ANSWER_MS = 10_000;

const SCROLLER = ".reader-slot";

const AHEAD = "100% 0px";

const OPAQUE = "null";

const FAILED: DrawAnswer = { kind: "failed" };

function useNear(box: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = box.current;

    if (near || element === null) return NOTHING;

    const watcher = new IntersectionObserver(
      (seen) => {
        if (seen.some(({ isIntersecting }) => isIntersecting)) setNear(true);
      },
      { root: element.closest(SCROLLER), rootMargin: AHEAD },
    );

    watcher.observe(element);

    return () => {
      watcher.disconnect();
    };
  }, [box, near]);

  return near;
}

export interface Diagram {
  readonly answer: DrawAnswer | null;
  readonly asked: boolean;
  readonly loaded: () => void;
}

export function useDiagram(
  text: string,
  box: RefObject<HTMLElement | null>,
  frame: RefObject<HTMLIFrameElement | null>,
): Diagram {
  const fits = text.length <= DIAGRAM_MAX_LENGTH;
  const near = useNear(box);
  const [loads, setLoads] = useState(0);
  const [colors, setColors] = useState<DiagramColors | null>(null);
  const [answer, setAnswer] = useState<DrawAnswer | null>(null);
  const asked = fits && near && answer?.kind !== "failed";

  useEffect(() => {
    const within = box.current;

    return asked && within !== null ? watchDiagramColors(within, setColors) : NOTHING;
  }, [asked, box]);

  useEffect(() => {
    if (!asked) return NOTHING;

    const overdue = window.setTimeout(() => {
      setAnswer(FAILED);
    }, ANSWER_MS);

    const listen = ({ source, origin, data }: MessageEvent<unknown>): void => {
      if (source === null || source !== frame.current?.contentWindow || origin !== OPAQUE) return;

      const { data: read } = DrawAnswerSchema.safeParse(data);

      if (read === undefined) return;

      window.clearTimeout(overdue);
      window.removeEventListener("message", listen);
      setAnswer(read);
    };

    window.addEventListener("message", listen);

    if (loads > 0 && colors !== null) {
      const request: DrawRequest = { text, colors };

      frame.current?.contentWindow?.postMessage(request, "*");
    }

    return () => {
      window.clearTimeout(overdue);
      window.removeEventListener("message", listen);
    };
  }, [asked, colors, frame, loads, text]);

  const loaded = useCallback(() => {
    setLoads((before) => before + 1);

    if (loads > 0) setAnswer(FAILED);
  }, [loads]);

  return { answer, asked, loaded };
}
