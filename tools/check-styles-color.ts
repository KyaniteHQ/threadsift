export type Tokens = Readonly<Record<string, string>>;

type Scheme = "light" | "dark";

interface Color {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

const TRANSPARENT: Color = { red: 0, green: 0, blue: 0, alpha: 0 };
const HEX = /^#(?<red>[\da-f]{2})(?<green>[\da-f]{2})(?<blue>[\da-f]{2})$/u;
const CALL = /^(?<name>[a-z-]+)\((?<args>[\s\S]*)\)$/u;
const SHARE = /^(?<color>[\s\S]+?)\s+(?<percent>\d+)%$/u;

function argumentsOf(text: string): Array<string> {
  const found: Array<string> = [];
  let depth = 0;
  let start = 0;

  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at);

    if (char === "(") depth++;
    if (char === ")") depth--;

    if (char === "," && depth === 0) {
      found.push(text.slice(start, at).trim());
      start = at + 1;
    }
  }

  return [...found, text.slice(start).trim()];
}

function mixed(first: Color, second: Color, share: number): Color {
  const alpha = first.alpha * share + second.alpha * (1 - share);
  const channel = (one: number, other: number) =>
    alpha === 0 ? 0 : (one * first.alpha * share + other * second.alpha * (1 - share)) / alpha;

  return {
    red: channel(first.red, second.red),
    green: channel(first.green, second.green),
    blue: channel(first.blue, second.blue),
    alpha,
  };
}

export function resolvedColor(value: string, tokens: Tokens, scheme: Scheme): Color {
  if (value === "transparent") return TRANSPARENT;

  const hex = HEX.exec(value)?.groups;

  if (hex !== undefined) {
    return {
      red: Number.parseInt(hex["red"] ?? "", 16),
      green: Number.parseInt(hex["green"] ?? "", 16),
      blue: Number.parseInt(hex["blue"] ?? "", 16),
      alpha: 1,
    };
  }

  const call = CALL.exec(value)?.groups;
  const [first = "", second = "", third = ""] = argumentsOf(call?.["args"] ?? "");
  const colorOf = (text: string) => resolvedColor(text, tokens, scheme);

  if (call?.["name"] === "var") {
    const token = tokens[first];

    if (token !== undefined) return colorOf(token);
  }

  if (call?.["name"] === "light-dark") return colorOf(scheme === "light" ? first : second);

  if (call?.["name"] === "color-mix" && first === "in srgb") {
    const share = SHARE.exec(second)?.groups;

    if (share !== undefined) {
      return mixed(colorOf(share["color"] ?? ""), colorOf(third), Number(share["percent"]) / 100);
    }
  }

  throw new Error(`the check cannot read the colour "${value}"`);
}

function over(top: Color, ground: Color): Color {
  return mixed({ ...top, alpha: 1 }, ground, top.alpha);
}

function linear(channel: number): number {
  const part = channel / 255;

  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
}

function luminance({ red, green, blue }: Color): number {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

export function contrastOf(ink: Color, ground: Color, under: Color): number {
  const drawn = over(ground, under);
  const levels = [luminance(over(ink, drawn)), luminance(drawn)];

  return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
}
