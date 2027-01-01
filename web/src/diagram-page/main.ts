import "../app/zod-jitless.ts";
import type { InitializeConfig, Mermaid } from "mermaid";

import {
  DIAGRAM_MAX_LENGTH,
  DrawAnswerSchema,
  DrawRequestSchema,
} from "../reader/diagram-messages.ts";
import type { DiagramColors, DrawAnswer, DrawRequest } from "../reader/diagram-messages.ts";

declare const mermaid: Mermaid;

const DRAWING_ID = "drawing";

const FAILED: DrawAnswer = { kind: "failed" };

const MAX_EDGES = 500;

const LOCKED = ["theme", "themeVariables", "fontFamily", "look", "darkMode"];

const CHANNELS = [1, 3, 5];

const MIXED_IN = 0.45;

function mixed(color: string, other: string): string {
  const pairs = CHANNELS.map((at) => {
    const [own, added] = [color, other].map((hex) => Number.parseInt(hex.slice(at, at + 2), 16));

    return Math.round((own ?? 0) * (1 - MIXED_IN) + (added ?? 0) * MIXED_IN)
      .toString(16)
      .padStart(2, "0");
  });

  return `#${pairs.join("")}`;
}

function themeOf({ background, surface, text, line, hues, dark }: DiagramColors) {
  const fills = [...hues, ...hues.map((hue) => mixed(hue, text))];
  const labels = fills.map(() => background);
  const [, , strong] = hues;

  return {
    darkMode: dark,
    background,
    primaryColor: surface,
    primaryTextColor: text,
    primaryBorderColor: line,
    secondaryColor: background,
    secondaryTextColor: text,
    secondaryBorderColor: line,
    tertiaryColor: background,
    tertiaryTextColor: text,
    tertiaryBorderColor: line,
    lineColor: text,
    noteBkgColor: background,
    noteTextColor: text,
    noteBorderColor: line,
    rowOdd: surface,
    rowEven: background,
    erMarkerFill: background,
    altSectionBkgColor: background,
    gridColor: line,
    doneTaskBkgColor: background,
    doneTaskBorderColor: line,
    critBkgColor: strong,
    critBorderColor: strong,
    critTextColor: background,
    todayLineColor: strong,
    seriesColorArray: fills,
    seriesTextColor: background,
    pieSectionTextColor: background,
    pieOpacity: "1",
    plotColorArray: fills,
    cScale: fills,
    cScaleLabel: labels,
    git: fills,
    gitBranchLabel: labels,
  };
}

function configOf(colors: DiagramColors): InitializeConfig {
  return {
    securityLevel: "stricter",
    secure: LOCKED,
    maxTextSize: DIAGRAM_MAX_LENGTH,
    maxEdges: MAX_EDGES,
    theme: "base",
    fontFamily: "system-ui, sans-serif",
    themeVariables: themeOf(colors),
  };
}

async function draw({ text, colors }: DrawRequest): Promise<DrawAnswer> {
  const { svg } = await mermaid.render(DRAWING_ID, text, { config: configOf(colors) });
  const drawing = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;

  if (!(drawing instanceof SVGSVGElement)) return FAILED;

  for (const link of drawing.querySelectorAll("a")) link.replaceWith(...link.childNodes);

  const { width, height } = drawing.viewBox.baseVal;

  document.body.replaceChildren(drawing);

  return DrawAnswerSchema.safeParse({ kind: "drawn", width, height }).data ?? FAILED;
}

async function answer(request: DrawRequest): Promise<void> {
  const drawn = await draw(request).catch(() => FAILED);

  window.parent.postMessage(drawn, location.origin);
}

mermaid.initialize({ startOnLoad: false });

window.addEventListener("message", ({ source, origin, data }: MessageEvent<unknown>) => {
  if (source !== window.parent || source === window || origin !== location.origin) return;

  const { data: request } = DrawRequestSchema.safeParse(data);

  if (request !== undefined) void answer(request);
});
