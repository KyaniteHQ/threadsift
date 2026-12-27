export interface Screen {
  readonly rem: number;
  readonly em: () => number;
  readonly width: number;
  readonly tokenOf: (name: string) => number | undefined;
}

type Length = (screen: Screen) => number;

const TOKEN =
  /\s*(?<token>--[\w-]+|[+-]?(?:\d+\.?\d*|\.\d+)(?:[a-z%]+)?|[a-z-]+\(|[-+*/(),]|[^\s,()]+)/uy;
const NUMBER = /^(?<size>[+-]?[\d.]+)(?<unit>[a-z%]*)$/u;
const KEYWORD_STEP = 1.2;
const compiled = new Map<string, Length>();

function partsOf(text: string): Array<string> {
  const parts: Array<string> = [];

  TOKEN.lastIndex = 0;

  for (let found = TOKEN.exec(text); found !== null; found = TOKEN.exec(text)) {
    parts.push(found.groups?.["token"] ?? "");
  }

  return parts;
}

function measureOf(part: string): Length {
  if (part === "smaller") return ({ em }) => em() / KEYWORD_STEP;
  if (part === "larger") return ({ em }) => em() * KEYWORD_STEP;

  const { size = "", unit = "" } = NUMBER.exec(part)?.groups ?? {};
  const count = size === "" ? Number.NaN : Number(size);

  switch (unit) {
    case "":
    case "px":
      return () => count;
    case "rem":
      return ({ rem }) => count * rem;
    case "em":
      return ({ em }) => count * em();
    case "%":
      return ({ em }) => (count / 100) * em();
    case "vw":
    case "cqi":
    case "cqw":
      return ({ width }) => (count / 100) * width;
    default:
      return () => Number.NaN;
  }
}

function compile(text: string): Length {
  const parts = partsOf(text);
  let at = 0;

  const listed = (): Array<Length> => {
    const found: Array<Length> = [];

    while (at < parts.length && parts[at] !== ")") {
      if (parts[at] === ",") at++;
      else found.push(sum());
    }

    at++;

    return found;
  };

  const variable = (): Length => {
    const name = parts[at++] ?? "";
    const [fallback] = listed();

    return (screen) => screen.tokenOf(name) ?? fallback?.(screen) ?? Number.NaN;
  };

  const single = (): Length => {
    const part = parts[at++] ?? "";

    if (part === "var(") return variable();

    if (!part.endsWith("(")) return measureOf(part);

    const given = listed();
    const [first, second, third] = given;

    if (part === "max(") return (screen) => Math.max(...given.map((each) => each(screen)));
    if (part === "min(") return (screen) => Math.min(...given.map((each) => each(screen)));

    if (part === "clamp(" && first && second && third) {
      return (screen) => Math.max(first(screen), Math.min(second(screen), third(screen)));
    }

    return (part === "(" || part === "calc(") && first ? first : () => Number.NaN;
  };

  const product = (): Length => {
    let total = single();

    while (parts[at] === "*" || parts[at] === "/") {
      const before = total;
      const divides = parts[at++] === "/";
      const by = single();

      total = (screen) => (divides ? before(screen) / by(screen) : before(screen) * by(screen));
    }

    return total;
  };

  function sum(): Length {
    let total = product();

    while (parts[at] === "+" || parts[at] === "-") {
      const before = total;
      const sign = parts[at++] === "-" ? -1 : 1;
      const by = product();

      total = (screen) => before(screen) + sign * by(screen);
    }

    return total;
  }

  const total = sum();

  return at >= parts.length ? total : () => Number.NaN;
}

export function pixelsOf(text: string, screen: Screen): number {
  const length = compiled.get(text) ?? compile(text);

  compiled.set(text, length);

  return length(screen);
}
