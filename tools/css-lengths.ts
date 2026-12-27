export type Tokens = ReadonlyMap<string, string>;

export interface Screen {
  readonly rem: number;
  readonly em: number;
  readonly width: number;
}

const TOKEN =
  /\s*(?<token>--[\w-]+|[+-]?(?:\d+\.?\d*|\.\d+)(?:[a-z%]+)?|[a-z-]+\(|[-+*/(),]|[\w-]+)/uy;
const NUMBER = /^(?<size>[+-]?[\d.]+)(?<unit>[a-z%]*)$/u;

function partsOf(text: string): Array<string> {
  const parts: Array<string> = [];

  TOKEN.lastIndex = 0;

  for (let found = TOKEN.exec(text); found !== null; found = TOKEN.exec(text)) {
    parts.push(found.groups?.["token"] ?? "");
  }

  return parts;
}

function pixelsIn(part: string, { rem, em, width }: Screen): number {
  const { size = "", unit = "" } = NUMBER.exec(part)?.groups ?? {};
  const units: Readonly<Record<string, number>> = { "": 1, px: 1, rem, em, vw: width / 100 };

  return size === "" ? Number.NaN : Number(size) * (units[unit] ?? Number.NaN);
}

export function pixelsOf(text: string, tokens: Tokens, screen: Screen): number {
  const parts = partsOf(text);
  let at = 0;

  const listed = (): Array<number> => {
    const found: Array<number> = [];

    while (at < parts.length && parts[at] !== ")") {
      if (parts[at] === ",") at++;
      else found.push(sum());
    }

    at++;

    return found;
  };

  const variable = (): number => {
    const held = tokens.get(parts[at++] ?? "");
    const [fallback = Number.NaN] = listed();

    return held === undefined ? fallback : pixelsOf(held, tokens, screen);
  };

  const single = (): number => {
    const part = parts[at++] ?? "";

    switch (part) {
      case "(":
      case "calc(":
        return listed()[0] ?? Number.NaN;
      case "var(":
        return variable();
      case "max(":
        return Math.max(...listed());
      case "min(":
        return Math.min(...listed());
      case "clamp(": {
        const [least = Number.NaN, wanted = Number.NaN, most = Number.NaN] = listed();

        return Math.max(least, Math.min(wanted, most));
      }
      default:
        return pixelsIn(part, screen);
    }
  };

  const product = (): number => {
    let total = single();

    while (parts[at] === "*" || parts[at] === "/") {
      total = parts[at++] === "*" ? total * single() : total / single();
    }

    return total;
  };

  function sum(): number {
    let total = product();

    while (parts[at] === "+" || parts[at] === "-") {
      total = parts[at++] === "+" ? total + product() : total - product();
    }

    return total;
  }

  const total = sum();

  return at >= parts.length ? total : Number.NaN;
}
