import { reaches, rulesOf, winnerOf } from "./css-cascade.ts";
import type { Compound, Place, Rule, Sheet } from "./css-cascade.ts";
import { pixelsOf } from "./css-lengths.ts";

type Choice = Readonly<Record<string, string>>;

export interface KnownInversion {
  readonly selector: string;
  readonly look: Choice;
  readonly by: number;
}

interface State {
  readonly choice: Choice;
  readonly width: number;
  readonly rem: number;
}

interface Text extends Place {
  readonly rule: Rule;
}

interface Winner {
  readonly text: Text;
  readonly rule: Rule;
  readonly section: Rule | undefined;
  readonly sectionPlace: Place;
}

interface Finding {
  readonly kind: "floor" | "order" | "unknown";
  readonly by: number;
  readonly problem: string;
}

interface Screenful {
  readonly width: number;
  readonly applying: ReadonlyArray<Rule>;
  readonly roots: ReadonlyMap<string, string>;
  readonly winners: ReadonlyArray<Winner>;
}

const LABEL_FLOOR_PX = 12;
const READING_FLOOR_PX = 16;
const USUAL_FONT_PX = 16;
const FONTS_PX = [16, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24];
const NARROWEST_PX = 320;
const WIDEST_PX = 1920;
const WIDTH_STEP_PX = 160;
const ROUNDING_PX = 0.01;
const DEPTH_MAX = 12;

const TITLES = [".rd-title", ".pg-title"];
const SECTION = ".rd-h";
const POST = ".md";
const HEADINGS = [...TITLES, SECTION, ".h-2", ".h-3"];
const LOWER = /^(?:h[3-6]|\.h(?:-\d)?)$/u;
const BAND = "data-bp";
const BAND_TOKEN = /^--bp-(?<band>[\w-]+)$/u;
const NAME = /--[\w-]+/gu;
const INHERITS = new Set(["inherit", "unset"]);

const has = (compound: Compound, names: ReadonlyArray<string>) =>
  names.some((name) => compound.has(name));

function neededBy(rules: ReadonlyArray<Rule>): Set<string> {
  const needed = new Set(["font-size"]);

  for (const name of needed) {
    for (const { declarations } of rules) {
      for (const [found] of (declarations.get(name) ?? "").matchAll(NAME)) needed.add(found);
    }
  }

  return needed;
}

function choicesOf(rules: ReadonlyArray<Rule>): Array<Choice> {
  const values = new Map<string, Set<string>>();

  for (const { attribute, value } of rules.flatMap(({ conditions }) => conditions)) {
    if (attribute !== BAND) {
      values.set(attribute, (values.get(attribute) ?? new Set<string>()).add(value));
    }
  }

  const alone = [...values].flatMap(([attribute, options]) =>
    [...options].map((value) => [attribute, value] as const),
  );
  const pairs = alone.flatMap(([attribute, value], at) =>
    alone
      .slice(at + 1)
      .flatMap(([other, second]) =>
        other === attribute ? [] : [{ [attribute]: value, [other]: second }],
      ),
  );

  return [{}, ...alone.map(([attribute, value]) => ({ [attribute]: value })), ...pairs];
}

function bandsIn(rules: ReadonlyArray<Rule>): Map<string, number> {
  const asked = rules.flatMap(({ conditions }) =>
    conditions.flatMap(({ attribute, value }) =>
      attribute === BAND ? [[value, Number.POSITIVE_INFINITY] as const] : [],
    ),
  );
  const given = rules.flatMap(({ declarations }) =>
    [...declarations].flatMap(([name, value]) => {
      const band = BAND_TOKEN.exec(name)?.groups?.["band"];

      return band === undefined ? [] : [[band, Number(value.replace("px", ""))] as const];
    }),
  );

  return new Map([...asked, ...given]);
}

function widthsFor(bands: ReadonlyMap<string, number>): Array<number> {
  const steps = Array.from(
    { length: (WIDEST_PX - NARROWEST_PX) / WIDTH_STEP_PX + 1 },
    (_, step) => NARROWEST_PX + step * WIDTH_STEP_PX,
  );

  const limits = [...bands.values()].filter((limit) => Number.isFinite(limit));

  return [...steps, ...limits.flatMap((limit) => [limit - 1, limit])].toSorted(
    (one, other) => one - other,
  );
}

const bandsAt = (width: number, bands: ReadonlyMap<string, number>) =>
  new Set([...bands].flatMap(([band, limit]) => (width < limit ? [band] : [])));

function holdsUnder({ conditions }: Rule, choice: Choice, bands: ReadonlySet<string>): boolean {
  return conditions.every(({ attribute, value, holds }) =>
    attribute === BAND ? bands.has(value) === holds : (choice[attribute] === value) === holds,
  );
}

function namesOf({ around, last }: Place): Set<string> {
  const names = new Set(last);

  for (const each of around) {
    for (const name of each) names.add(name);
  }

  return names;
}

class Measure {
  readonly #rules: ReadonlyArray<Rule>;
  readonly #roots: ReadonlyMap<string, string>;
  readonly #tokens = new Map<string, number>();
  readonly #state: State;

  constructor(rules: ReadonlyArray<Rule>, roots: ReadonlyMap<string, string>, state: State) {
    this.#rules = rules;
    this.#roots = roots;
    this.#state = state;
  }

  #token(name: string, place: Place, depth: number): number | undefined {
    const held = this.#tokens.get(name);

    if (held !== undefined) return held;

    const root = this.#roots.get(name);

    if (root !== undefined) {
      const size = this.#size(root, place, depth);

      if (!root.includes("em")) this.#tokens.set(name, size);

      return size;
    }

    const near = winnerOf(this.#rules, name, {
      around: [],
      last: namesOf(place),
      within: place.within,
    });
    const values = (near === undefined ? this.#rules : [near]).flatMap(
      ({ declarations }) => declarations.get(name) ?? [],
    );

    return values.length === 0
      ? undefined
      : Math.min(...values.map((value) => this.#size(value, place, depth)));
  }

  #size(value: string, place: Place, depth: number): number {
    const { rem, width } = this.#state;

    if (depth > DEPTH_MAX) return Number.NaN;

    if (INHERITS.has(value)) return this.#around(place, depth + 1);

    return pixelsOf(value, {
      rem,
      width,
      em: () => this.#around(place, depth + 1),
      tokenOf: (name) => this.#token(name, place, depth + 1),
    });
  }

  #around({ around, within }: Place, depth: number): number {
    if (depth > DEPTH_MAX) return Number.NaN;

    for (let at = around.length - 1; at >= 0; at--) {
      const last = around[at] ?? new Set<string>();
      const place = { around: around.slice(0, at), last, within };
      const rule = winnerOf(this.#rules, "font-size", place);

      if (rule !== undefined && rule.last.size > 0) return this.of(rule, place, depth + 1);
    }

    const app = this.#roots.get("font-size");

    return app === undefined
      ? this.#state.rem
      : this.#size(app, { around: [], last: new Set(), within: "" }, depth + 1);
  }

  of(rule: Rule, place: Place, depth = 0): number {
    return this.#size(rule.declarations.get("font-size") ?? "inherit", place, depth);
  }
}

function shown(size: number): string {
  return `${size.toFixed(1)}px`;
}

function lookOf({ choice, rem, width }: State): string {
  const look = Object.entries(choice).map(
    ([attribute, value]) => `${attribute.slice("data-".length)} ${value}`,
  );

  return `with ${look.join(", ") || "the default Look"} at ${String(width)}px wide and a browser font of ${String(rem)}px`;
}

function inversionOf({ last, around }: Text, size: number, section: number): string | null {
  const isTitle = has(last, TITLES);
  const isLower =
    !isTitle &&
    !last.has(SECTION) &&
    [...last].some((name) => LOWER.test(name)) &&
    around.length > 0;

  if (isTitle && size < section - ROUNDING_PX) return "smaller";

  return isLower && size > section + ROUNDING_PX ? "larger" : null;
}

function winnersFor(texts: ReadonlyArray<Text>, rules: ReadonlyArray<Rule>): Array<Winner> {
  return texts.flatMap((text) => {
    const rule = winnerOf(rules, "font-size", text);
    const sectionPlace = { around: text.around, last: new Set([SECTION]), within: text.within };

    const isOverridden = rule !== undefined && rule !== text.rule && reaches(text.rule, rule);

    return rule === undefined || isOverridden || !rules.includes(text.rule)
      ? []
      : [{ text, rule, sectionPlace, section: winnerOf(rules, "font-size", sectionPlace) }];
  });
}

function judged(winner: Winner, measure: Measure): Array<Finding> {
  const { text, rule, section, sectionPlace } = winner;
  const size = measure.of(rule, text);
  const floor = has(text.last, [".h-2", ".h-3", POST]) ? READING_FLOOR_PX : LABEL_FLOOR_PX;
  const limit = section === undefined ? Number.NaN : measure.of(section, sectionPlace);
  const inversion = inversionOf(text, size, limit);

  if (Number.isNaN(size)) {
    return [{ kind: "unknown", by: 0, problem: "has a size this check cannot measure" }];
  }

  const findings: Array<Finding> = [];

  if (size < floor - ROUNDING_PX) {
    findings.push({
      kind: "floor",
      by: 0,
      problem: `is ${shown(size)}, under ${String(floor)}px`,
    });
  }

  if (inversion !== null) {
    findings.push({
      kind: "order",
      by: Math.abs(size - limit),
      problem: `is ${shown(size)}, ${inversion} than the section heading .rd-h (${shown(limit)})`,
    });
  }

  return findings;
}

function rootsOf(rules: ReadonlyArray<Rule>): Map<string, string> {
  const roots = new Map<string, string>();
  const setters = rules
    .filter(({ last }) => last.size === 0)
    .toSorted((one, other) => one.conditions.length - other.conditions.length);

  for (const { declarations } of setters) {
    for (const [name, value] of declarations) roots.set(name, value);
  }

  return roots;
}

function screensFor(
  choice: Choice,
  rules: ReadonlyArray<Rule>,
  texts: ReadonlyArray<Text>,
): Array<Screenful> {
  const bands = bandsIn(rules);
  const held = new Map<string, Omit<Screenful, "width">>();

  return widthsFor(bands).map((width) => {
    const under = bandsAt(width, bands);
    const key = [...under].join(" ");
    const applying = rules.filter((rule) => holdsUnder(rule, choice, under));
    const known = held.get(key) ?? {
      applying,
      winners: winnersFor(texts, applying),
      roots: rootsOf(applying),
    };

    held.set(key, known);

    return {
      width,
      applying: known.applying,
      roots: known.roots,
      winners: known.winners,
    };
  });
}

function entryFor(
  known: ReadonlyArray<KnownInversion>,
  { rule }: Text,
  by: number,
  { choice, rem }: State,
): KnownInversion | undefined {
  const scale = Math.max(rem, USUAL_FONT_PX) / USUAL_FONT_PX;

  return known.find(
    (each) =>
      each.selector === rule.selector &&
      Object.entries(each.look).every(([name, value]) => choice[name] === value) &&
      by <= each.by * scale + ROUNDING_PX,
  );
}

export function typeScaleProblems(
  sheets: ReadonlyArray<Sheet>,
  known: ReadonlyArray<KnownInversion> = [],
): Array<string> {
  const all = rulesOf(sheets);
  const needed = neededBy(all);
  const rules = all.filter(({ declarations }) =>
    [...declarations.keys()].some((name) => needed.has(name) || BAND_TOKEN.test(name)),
  );
  const texts: ReadonlyArray<Text> = rules.flatMap((rule) =>
    rule.last.size > 0 && rule.declarations.has("font-size")
      ? [{ rule, around: rule.around, last: rule.last, within: rule.within }]
      : [],
  );
  const found = new Map<string, string>();
  const met = new Set<KnownInversion>();

  const note = (winner: Winner, measure: Measure, state: State): void => {
    const at = `${winner.text.rule.path}: ${winner.text.rule.selector}`;

    for (const { kind, by, problem } of judged(winner, measure)) {
      const key = `${at} ${kind}`;
      const entry = kind === "order" ? entryFor(known, winner.text, by, state) : undefined;

      if (entry === undefined) {
        found.set(key, found.get(key) ?? `${at} ${problem}, ${lookOf(state)}`);
      } else if (state.rem === USUAL_FONT_PX) {
        met.add(entry);
      }
    }
  };

  for (const choice of choicesOf(rules)) {
    for (const { width, applying, roots, winners } of screensFor(choice, rules, texts)) {
      for (const rem of FONTS_PX) {
        const state = { choice, width, rem };
        const measure = new Measure(applying, roots, state);

        for (const winner of winners) note(winner, measure, state);
      }
    }
  }

  return [
    ...found.values(),
    ...HEADINGS.flatMap((name) =>
      texts.some(({ last }) => last.has(name))
        ? []
        : [`no rule gives ${name} a size: update the names in tools/type-scale.ts`],
    ),
    ...[...bandsIn(rules)].flatMap(([band, limit]) =>
      Number.isFinite(limit) ? [] : [`no token --bp-${band} says how wide the band ${band} is`],
    ),
    ...known.flatMap((entry) =>
      met.has(entry)
        ? []
        : [`${entry.selector} keeps its place now: remove it from tools/check-type-scale.ts`],
    ),
  ];
}
