import { readFileSync } from "node:fs";

import { LOOK_SETTINGS } from "../src/core/contract/look-contract.ts";
import { declarationRulesOf } from "./check-font-faces-css.ts";
import type { DeclarationRule } from "./check-font-faces-css.ts";
import { contrastOf, resolvedColor } from "./check-styles-color.ts";
import type { Tokens } from "./check-styles-color.ts";

const THEMES = ["light", "dark", "sepia"] as const;
const PAGE_GROUNDS = ["--bg", "--surface", "--surface-2", "--reader-bg", "--card-read"];
const TOPICS = ["0", "1", "2", "3", "4", "5", "6", "7", "none"];
const TOPIC_GROUNDS = TOPICS.map((id) => `--topic-${id}`);
const READER_WASHES = ["--highlight-flash", "--selection"];
const TEXT_FLOOR = 4.5;
const EDGE_FLOOR = 3;

interface Pairing {
  readonly floor: number;
  readonly inks: ReadonlyArray<string>;
  readonly grounds: ReadonlyArray<string>;
  readonly under?: string;
}

const PAIRINGS: ReadonlyArray<Pairing> = [
  {
    floor: TEXT_FLOOR,
    inks: ["--text", "--read-text", "--muted", "--acc-ink", "--ok", "--warn"],
    grounds: PAGE_GROUNDS,
  },
  { floor: TEXT_FLOOR, inks: ["--notice"], grounds: ["--notice-bg"], under: "--bg" },
  { floor: TEXT_FLOOR, inks: ["--notice"], grounds: ["--notice-bg"], under: "--surface" },
  { floor: TEXT_FLOOR, inks: ["--on-acc"], grounds: ["--acc", "--acc-hover"] },
  { floor: TEXT_FLOOR, inks: ["--on-highlight"], grounds: ["--highlight"] },
  {
    floor: TEXT_FLOOR,
    inks: ["--text", "--read-text"],
    grounds: READER_WASHES,
    under: "--reader-bg",
  },
  { floor: TEXT_FLOOR, inks: ["--on-toast"], grounds: ["--toast"] },
  {
    floor: TEXT_FLOOR,
    inks: ["--on-topic", "--on-topic-muted", "--on-topic-quote"],
    grounds: TOPIC_GROUNDS,
  },
  {
    floor: TEXT_FLOOR,
    inks: ["--on-band", "--band-muted", "--band-warn"],
    grounds: ["--band"],
  },
  { floor: TEXT_FLOOR, inks: ["--on-band-acc"], grounds: ["--band-acc"] },
  { floor: EDGE_FLOOR, inks: ["--ctl-line", "--reading"], grounds: PAGE_GROUNDS },
  { floor: EDGE_FLOOR, inks: ["--band-ctl-line", "--band-reading"], grounds: ["--band"] },
];

interface Style {
  readonly id: string;
  readonly rules: ReadonlyArray<DeclarationRule>;
  readonly base: Tokens;
  readonly sepia: Tokens;
}

function readSource(path: string): string {
  return readFileSync(new URL(`../design/system/styles/${path}`, import.meta.url), "utf8");
}

function selectorOf(id: string): string {
  return `[data-style="${id}"]`;
}

function sepiaSelectorOf(id: string): string {
  return `${selectorOf(id)}[data-theme="sepia"]`;
}

function readStyle(id: string): Style {
  const rules = declarationRulesOf(readSource(`${id}.css`));

  const declaredIn = (wanted: string): Tokens =>
    Object.fromEntries(
      rules.flatMap(({ selectors, declarations }) =>
        selectors.includes(wanted) ? declarations : [],
      ),
    );

  return {
    id,
    rules,
    base: declaredIn(selectorOf(id)),
    sepia: declaredIn(sepiaSelectorOf(id)),
  };
}

function strayRules({ id, rules }: Style): Array<string> {
  const isDefault = id === LOOK_SETTINGS.style.default;
  const selectors = rules.flatMap((rule) => rule.selectors);

  return [
    ...selectors.flatMap((selector) =>
      selector.startsWith(selectorOf(id)) || (isDefault && selector === ":root")
        ? []
        : [`${id}.css: "${selector}" applies outside ${selectorOf(id)}`],
    ),
    ...(isDefault && !selectors.includes(":root")
      ? [`${id}.css: the default Style does not set :root`]
      : []),
  ];
}

function missingNames({ id, base, sepia }: Style, names: ReadonlyArray<string>): Array<string> {
  return [
    ...names.flatMap((name) =>
      name in base ? [] : [`${id}.css: sets no ${name}, which another Style sets`],
    ),
    ...Object.keys(sepia).flatMap((name) =>
      name in base ? [] : [`${id}.css: only Sepia sets ${name}`],
    ),
  ];
}

function weakPairs({ id, base, sepia }: Style): Array<string> {
  return THEMES.flatMap((theme) => {
    const tokens = theme === "sepia" ? { ...base, ...sepia } : base;
    const scheme = theme === "dark" ? "dark" : "light";
    const colorOf = (name: string) => resolvedColor(`var(${name})`, tokens, scheme);

    return PAIRINGS.flatMap(({ floor, inks, grounds, under = "--bg" }) =>
      grounds.flatMap((ground) =>
        inks.flatMap((ink) => {
          const ratio = contrastOf(colorOf(ink), colorOf(ground), colorOf(under));

          return ratio >= floor
            ? []
            : [
                `${id} ${theme}: ${ink} on ${ground} over ${under} is ${ratio.toFixed(2)}:1, under ${String(floor)}:1`,
              ];
        }),
      ),
    );
  });
}

function drawingIn({ rules }: Style, selector: string): string | undefined {
  const declarations = rules.find(({ selectors }) => selectors.includes(selector))?.declarations;
  const stroke = declarations?.find(([name]) => name === "--stroke")?.[1] ?? "";

  return /^url\("(?<path>[^"]+)"\)$/u.exec(stroke)?.groups?.["path"];
}

function strokeProblems(style: Style): Array<string> {
  const { id, base, sepia } = style;

  return TOPICS.flatMap((topic) => {
    const name = `--topic-${topic}`;
    const element = `[data-topic="${topic}"]`;
    const plain = drawingIn(style, `${selectorOf(id)} ${element}`);
    const warm = drawingIn(style, `${sepiaSelectorOf(id)} ${element}`) ?? plain;

    return [
      { drawing: plain, color: base[name] ?? "" },
      { drawing: warm, color: sepia[name] ?? base[name] ?? "" },
    ].flatMap(({ drawing, color }) =>
      drawing === undefined || readSource(drawing).includes(`fill="${color}"`)
        ? []
        : [`${drawing}: its fill is not ${name}, ${color}`],
    );
  });
}

const styles = LOOK_SETTINGS.style.options.map((id) => readStyle(id));
const names = [...new Set(styles.flatMap(({ base }) => Object.keys(base)))];

const problems = styles.flatMap((style) => {
  const missing = [...strayRules(style), ...missingNames(style, names)];

  return missing.length > 0 ? missing : [...weakPairs(style), ...strokeProblems(style)];
});

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Styles: ${styles.length} Styles set the same ${names.length} names and hold the contrast floors in ${THEMES.length} Themes\n`,
);
