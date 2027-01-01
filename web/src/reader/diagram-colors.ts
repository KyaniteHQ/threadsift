import type { DiagramColors } from "./diagram-messages.ts";

const FORCED = "(forced-colors: active)";

const DARK = "(prefers-color-scheme: dark)";

const LOOK = ["data-style", "data-theme"];

const TOKENS = {
  background: "var(--surface-2)",
  surface: "var(--reader-bg)",
  text: "var(--text)",
  line: "var(--ctl-line)",
  hues: ["var(--code-name)", "var(--code-string)", "var(--code-type)", "var(--code-keyword)"],
} as const;

const SYSTEM = {
  background: "Canvas",
  surface: "Canvas",
  text: "CanvasText",
  line: "CanvasText",
  hues: ["CanvasText", "CanvasText", "CanvasText", "CanvasText"],
} as const;

const NUMBER = /\d+(?:\.\d+)?(?:e-?\d+)?/gu;

type Channels = readonly [red: number, green: number, blue: number];

function channelsOf(computed: string): Channels {
  const scale = computed.startsWith("color(srgb ") ? 255 : 1;
  const [red = 0, green = 0, blue = 0] = Array.from(
    computed.matchAll(NUMBER),
    ([number]) => Number(number) * scale,
  );

  return [red, green, blue];
}

function hexOf(channels: Channels): string {
  const pairs = channels.map((channel) => Math.round(channel).toString(16).padStart(2, "0"));

  return `#${pairs.join("")}`;
}

function lightnessOf([red, green, blue]: Channels): number {
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

export function diagramColors(within: Element): DiagramColors {
  const { hues, ...names } = matchMedia(FORCED).matches ? SYSTEM : TOKENS;
  const probe = document.createElement("span");

  probe.style.setProperty("forced-color-adjust", "none");
  within.append(probe);

  const read = (color: string): Channels => {
    probe.style.color = color;

    return channelsOf(getComputedStyle(probe).color);
  };

  const background = read(names.background);
  const text = read(names.text);
  const [first, second, third, fourth] = hues;
  const colors: DiagramColors = {
    background: hexOf(background),
    surface: hexOf(read(names.surface)),
    text: hexOf(text),
    line: hexOf(read(names.line)),
    hues: [hexOf(read(first)), hexOf(read(second)), hexOf(read(third)), hexOf(read(fourth))],
    dark: lightnessOf(background) < lightnessOf(text),
  };

  probe.remove();

  return colors;
}

export function watchDiagramColors(
  within: Element,
  show: (colors: DiagramColors) => void,
): () => void {
  const app = within.closest(".app");
  const system = [matchMedia(FORCED), matchMedia(DARK)];
  let shown = "";

  const read = (): void => {
    const colors = diagramColors(within);
    const next = JSON.stringify(colors);

    if (next === shown) return;

    shown = next;
    show(colors);
  };

  const look = new MutationObserver(read);

  if (app !== null) look.observe(app, { attributeFilter: LOOK });

  for (const query of system) query.addEventListener("change", read);

  read();

  return () => {
    look.disconnect();
    for (const query of system) query.removeEventListener("change", read);
  };
}
