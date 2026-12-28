export type Rgba = readonly [red: number, green: number, blue: number, alpha: number];

const LIGHT_SIDE = 0.18;

const canvas = document.createElement("canvas");
canvas.width = 1;
canvas.height = 1;
const pen = canvas.getContext("2d", { willReadFrequently: true });
const known = new Map<string, Rgba>();

function painted(text: string): Rgba {
  if (pen === null) throw new Error("This browser draws no canvas.");

  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = text;
  pen.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 0] = pen.getImageData(0, 0, 1, 1).data;

  return [red, green, blue, alpha / 255];
}

export function colorOf(text: string): Rgba {
  const held = known.get(text) ?? painted(text);

  known.set(text, held);

  return held;
}

export const over = ([red, green, blue, alpha]: Rgba, ground: Rgba): Rgba => [
  red * alpha + ground[0] * (1 - alpha),
  green * alpha + ground[1] * (1 - alpha),
  blue * alpha + ground[2] * (1 - alpha),
  1,
];

function linear(channel: number): number {
  const part = channel / 255;

  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
}

const luminance = ([red, green, blue]: Rgba) =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);

export const isLight = (color: Rgba) => luminance(color) > LIGHT_SIDE;

export function contrast(one: Rgba, other: Rgba): number {
  const levels = [luminance(one), luminance(other)];

  return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
}

const PAPER: Rgba = [255, 255, 255, 1];

export function groundOf(element: Element): Rgba | null {
  const parent = element.parentElement;

  if (parent === null) return PAPER;

  const { backgroundColor, backgroundImage } = getComputedStyle(parent);
  const fill = colorOf(backgroundColor);

  if (fill[3] === 1 && backgroundImage === "none") return fill;

  const behind = backgroundImage === "none" ? groundOf(parent) : null;

  return behind === null ? null : over(fill, behind);
}

export function groundAt(element: Element, x: number, y: number): Rgba | null {
  const stack = document.elementsFromPoint(x, y);
  const start = stack.indexOf(element);
  const layers: Array<Rgba> = [];

  for (const layer of start === -1 ? [] : stack.slice(start)) {
    const { backgroundColor, backgroundImage } = getComputedStyle(layer);

    if (backgroundImage !== "none" || layer.matches("img, svg, canvas, video")) return null;

    layers.push(colorOf(backgroundColor));

    if (colorOf(backgroundColor)[3] === 1) {
      return layers.reduceRight((under, top) => over(top, under));
    }
  }

  return null;
}
