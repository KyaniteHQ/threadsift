import { compoundsOf, listOf, sheetRulesOf, variantsOf } from "./css-sheet.ts";
import type { Declaration, SheetRule, Source } from "./css-sheet.ts";

type Finding = readonly [at: string, subject: string, message: string];
type Check = (rule: SheetRule, rules: ReadonlyArray<SheetRule>) => Array<Finding>;

const FORCED = /forced-colors:\s*active/u;
const PSEUDO_BOX = /::(?:before|after)$/u;
const SCROLLS = /\b(?:auto|scroll)\b/u;
const PLAIN_VH = /(?<![\w.-])\d*\.?\d+vh\b/iu;
const FADES_THEME =
  /^(?:all|background(?:-color)?|color|fill|stroke)\b|^(?:var\(--(?:dur|ease)|\.?\d|ease|linear|cubic-bezier|steps)/u;
const HIDES = /^overflow(?:-(?:x|y|block|inline))?$/u;
const REPAINTS = /^(?:background|border|outline|box-shadow|content|display|forced-color-adjust)\b/u;
const SYSTEM_GROUND =
  /\b(?:ActiveText|ButtonText|CanvasText|Highlight|LinkText|Mark|SelectedItem)\b/u;
const GROUND = /^(?:none|transparent)$|\b(?:gradient|url)\(|^var\(--(?:bg|surface|topic)\b/u;
const HOLDS_CHILDREN = /^(?:contain|transform|will-change)$/u;
const PLACED = /^(?:relative|absolute|fixed|sticky)$/u;
const PRESSED = /:(?:hover|active)\b/u;
const DISABLED = /:disabled|\[aria-disabled/u;
const CLASS = /\.(?<name>[a-z][\w-]*)/gu;
const SELECTOR_PART = /[.#]?[\w-]+|\[[^\]]*\]|:{1,2}[\w-]+(?:\([^)]*\))?/gu;

const STATE =
  /\.(?:active|checked|current|folded|invalid|on|open|over|pressed|read|selected|unread)\b|:checked|\[(?:aria-(?:current|pressed|selected|checked)|data-(?:state|selected|active|open))(?:="(?!false)[^"\]]*")?\]|\[data-[\w-]+="?(?:true|false)"?\]/gu;
const KEPT_IN_FORCED = /^(?:border|outline|text-decoration|font-weight|content|display)\b/u;
const VARIABLE = /var\((?<name>--[\w-]+)/gu;
const SCALES =
  /\d(?:rem|em|%|lh|rlh|ch|ex|cap|ic)\b|\b(?:inherit|larger|smaller|small|medium|large)\b/u;
const FIXED_LENGTH = /\d(?:px|pt|pc|cm|mm|in|q)\b/iu;

const UTILITIES: ReadonlyArray<readonly [utility: RegExp, message: string]> = [
  [
    /(?<![\w-])(?:overflow(?:-[xy])?-hidden|truncate)(?![\w-])|\boverflow(?:-?[xy])?:\s*["'`]?hidden\b/giu,
    "clips with overflow: hidden, a box that focus and text links can still scroll. Use the clip utilities",
  ],
  [
    /(?<![\w-])(?:min-|max-)?h-screen(?![\w-])|(?<=["'`[][^"'`\]\n]*)(?<![\w.])\d+(?:\.\d+)?vh\b/gu,
    "uses vh, which counts the space behind a phone's toolbars. Use dvh or svh",
  ],
  [
    /(?<![\w-])transition-(?:all|colors)(?![\w-])|\btransition(?:Property)?:\s*["'`]?(?:all|background|color|fill|stroke)\b|\btransition-\[(?:all|background|color|fill|stroke)\b/gu,
    "fades a theme colour, so text and ground disagree while the Theme switches. Fade opacity, or a registered property that only hover changes",
  ],
];

const valueOf = ({ declarations }: SheetRule, name: string) =>
  declarations.findLast((declaration) => declaration.name === name)?.value;

const isForced = ({ conditions }: SheetRule) =>
  conditions.some((condition) => FORCED.test(condition));

const partsIn = (selector: string) => new Set(selector.match(SELECTOR_PART));

const subjectOf = (selector: string) => compoundsOf(selector).at(-1) ?? "";

const classesIn = (compound: string) =>
  [...compound.matchAll(CLASS)].map(({ groups }) => groups?.["name"] ?? "");

function appliesWith(other: SheetRule, rule: SheetRule, selector: string): boolean {
  if (!other.conditions.every((condition) => rule.conditions.includes(condition))) return false;

  const candidates = other.selectors.flatMap((candidate) => variantsOf(candidate));

  return variantsOf(selector).every((variant) => {
    const parts = partsIn(variant);
    const [subject] = classesIn(subjectOf(variant));

    return candidates.some(
      (candidate) =>
        classesIn(subjectOf(candidate))[0] === subject &&
        [...partsIn(candidate)].every((part) => parts.has(part)),
    );
  });
}

const ruleFinding = ({ at, selectors }: SheetRule, message: string): Finding => [
  at,
  selectors.join(", "),
  message,
];

const valueFinding = (
  { selectors }: SheetRule,
  { at, name, value }: Declaration,
  message: string,
): Finding => [at, `${selectors.join(", ")} { ${name}: ${value} }`, message];

const scrollsToo = (selector: string, rule: SheetRule, rules: ReadonlyArray<SheetRule>) =>
  rules.some(
    (other) =>
      other.declarations.some(({ name, value }) => HIDES.test(name) && SCROLLS.test(value)) &&
      appliesWith(other, rule, selector),
  );

const hiddenOverflow: Check = (rule, rules) =>
  rule.declarations.flatMap((declaration) =>
    HIDES.test(declaration.name) &&
    /\bhidden\b/u.test(declaration.value) &&
    !SCROLLS.test(declaration.value) &&
    valueOf(rule, "scrollbar-gutter") === undefined &&
    (declaration.name === "overflow" ||
      !rule.selectors.every((selector) => scrollsToo(selector, rule, rules)))
      ? [
          valueFinding(
            rule,
            declaration,
            "hidden makes a box that focus, a text link or a script can still scroll. Use clip",
          ),
        ]
      : [],
  );

const plainVh: Check = (rule) =>
  rule.declarations.flatMap((declaration) =>
    PLAIN_VH.test(declaration.value)
      ? [
          valueFinding(
            rule,
            declaration,
            "vh counts the space behind a phone's toolbars. Use dvh, or svh for a size that must not change",
          ),
        ]
      : [],
  );

const fadedTheme: Check = (rule) =>
  rule.declarations.flatMap((declaration) =>
    /^transition(?:-property)?$/u.test(declaration.name) &&
    listOf(declaration.value).some((part) => FADES_THEME.test(part))
      ? [
          valueFinding(
            rule,
            declaration,
            "a Theme switch changes the text at once and fades this colour, so they lose contrast. Fade opacity, or a registered property that only hover changes",
          ),
        ]
      : [],
  );

const looseScroller: Check = (rule, rules) => {
  const vertical = (valueOf(rule, "overflow-y") ?? valueOf(rule, "overflow"))?.split(" ").at(-1);

  if (!SCROLLS.test(vertical ?? "")) return [];

  return rule.selectors.flatMap((selector) => {
    const partners = rules.filter((other) => appliesWith(other, rule, selector));
    const holds = partners.some(
      (other) =>
        PLACED.test(valueOf(other, "position") ?? "") ||
        other.declarations.some(({ name }) => HOLDS_CHILDREN.test(name)),
    );
    const settled =
      vertical === "scroll" ||
      partners.some(
        (other) =>
          valueOf(other, "scrollbar-gutter") !== undefined ||
          valueOf(other, "scrollbar-width") === "none",
      );
    const one = { ...rule, selectors: [selector] };

    return [
      ...(holds
        ? []
        : [
            ruleFinding(
              one,
              "scrolls but is not positioned, so an absolutely placed child escapes it and stretches the page. Add position: relative",
            ),
          ]),
      ...(settled
        ? []
        : [
            ruleFinding(
              one,
              "scrolls and does not say what happens to its width when the scrollbar comes and goes. Set scrollbar-gutter: stable, or auto when its content stays the same while it is open",
            ),
          ]),
    ];
  });
};

const forcedGround: Check = (rule) => {
  const ground = rule.declarations.find(
    ({ name, value }) => /^background(?:-color)?$/u.test(name) && SYSTEM_GROUND.test(value),
  );

  return isForced(rule) &&
    ground !== undefined &&
    valueOf(rule, "color") !== undefined &&
    valueOf(rule, "forced-color-adjust") !== "none" &&
    !rule.selectors.every((selector) => PSEUDO_BOX.test(selector))
    ? [
        valueFinding(
          rule,
          ground,
          "the browser paints its own backplate behind the text of this ground in forced colours. Add forced-color-adjust: none",
        ),
      ]
    : [];
};

const vanishingMark: Check = (rule, rules) => {
  const ground = rule.declarations.find(({ name }) => /^background(?:-color)?$/u.test(name));
  const isBox = /^(?:""|'')$/u.test(valueOf(rule, "content") ?? "");

  if (isForced(rule) || !isBox || ground === undefined || GROUND.test(ground.value)) return [];

  return rule.selectors.flatMap((selector) =>
    !PSEUDO_BOX.test(selector) ||
    valueOf(rule, "forced-color-adjust") === "none" ||
    rules.some(
      (other) =>
        isForced(other) &&
        other.declarations.some(({ name }) => REPAINTS.test(name)) &&
        other.selectors.some(
          (candidate) =>
            candidate === selector ||
            selector.endsWith(` ${candidate}`) ||
            candidate.endsWith(` ${selector}`),
        ),
    )
      ? []
      : [
          valueFinding(
            { ...rule, selectors: [selector] },
            ground,
            "this mark is only a background, which forced colours remove. Give it a system colour under @media (forced-colors: active)",
          ),
        ],
  );
};

const setsAgain = (later: string, earlier: string) =>
  later === earlier || (!later.startsWith("--") && earlier.startsWith(`${later}-`));

const lostOverride: Check = (rule, rules) => {
  if (rule.conditions.length === 0) return [];

  const later = rules
    .slice(rules.indexOf(rule) + 1)
    .filter(
      ({ path, conditions }) =>
        path === rule.path &&
        conditions.length < rule.conditions.length &&
        conditions.every((condition) => rule.conditions.includes(condition)),
    );

  return rule.declarations.flatMap((declaration) => {
    const winner = later.find(
      ({ selectors, declarations }) =>
        selectors.some((selector) => rule.selectors.includes(selector)) &&
        declarations.some(({ name }) => setsAgain(name, declaration.name)),
    );

    return winner === undefined || declaration.value.endsWith("!important")
      ? []
      : [
          valueFinding(
            rule,
            declaration,
            `has no effect, because ${winner.at} sets it again without the condition. Move this rule below it`,
          ),
        ];
  });
};

const pressedWhileDisabled: Check = (rule, rules) => {
  if (!rule.selectors.some((selector) => PRESSED.test(selector))) return [];

  const disabled = new Set(
    rules.flatMap(({ selectors }) =>
      selectors
        .flatMap((selector) => compoundsOf(selector))
        .flatMap((compound) =>
          DISABLED.test(compound.replaceAll(/:not\(.*\)/gu, "")) ? classesIn(compound) : [],
        ),
    ),
  );
  const canBeDisabled = (name: string) =>
    [...disabled].some((base) => name === base || name.startsWith(`${base}-`));

  return rule.selectors.flatMap((selector) =>
    compoundsOf(selector).some(
      (compound) =>
        PRESSED.test(compound) && classesIn(compound).some((name) => canBeDisabled(name)),
    ) && !DISABLED.test(selector)
      ? [
          ruleFinding(
            { ...rule, selectors: [selector] },
            "also answers the pointer while the control is disabled. Add :not(:disabled, [aria-disabled])",
          ),
        ]
      : [],
  );
};

const survives = ({ name, value }: Declaration) =>
  KEPT_IN_FORCED.test(name) &&
  !/^(?:none|0|transparent)$/u.test(value) &&
  (!name.endsWith("-color") || SYSTEM_GROUND.test(value));

const lostState: Check = (rule, rules) => {
  const mark = rule.declarations.find(
    ({ name, value }) =>
      /^(?:background(?:-color)?|box-shadow)$/u.test(name) &&
      !/^(?:none|transparent)$/u.test(value),
  );

  if (isForced(rule) || mark === undefined || valueOf(rule, "content") !== undefined) return [];

  return rule.selectors.flatMap((selector) => {
    const states = compoundsOf(selector).flatMap((compound) => compound.match(STATE) ?? []);
    const marks = (candidate: string) => states.some((state) => candidate.includes(state));
    const isKept = rules.some((other) => {
      const own = {
        ...other,
        selectors: other.selectors.filter((candidate) => marks(candidate)),
        conditions: other.conditions.filter((condition) => !FORCED.test(condition)),
      };

      return (
        other.declarations.some((declaration) =>
          isForced(other) ? REPAINTS.test(declaration.name) : survives(declaration),
        ) && appliesWith(own, rule, selector)
      );
    });

    return states.length === 0 || isKept || valueOf(rule, "forced-color-adjust") === "none"
      ? []
      : [
          valueFinding(
            { ...rule, selectors: [selector] },
            mark,
            "only a fill or a shadow marks this state, and forced colours remove both. Mark it with a border, an outline or a system colour under @media (forced-colors: active)",
          ),
        ];
  });
};

const fixedTextSize: Check = (rule, rules) => {
  if (rule !== rules[0]) return [];

  const definitionsOf = (value: string) =>
    [...value.matchAll(VARIABLE)].map(({ groups }) =>
      rules.flatMap(({ declarations }) =>
        declarations.filter(({ name }) => name === groups?.["name"]),
      ),
    );

  const scales = (value: string, seen: ReadonlyArray<string>): boolean =>
    SCALES.test(value) ||
    definitionsOf(value).some(
      (definitions) =>
        definitions.length > 0 &&
        definitions.every(
          ({ name, value: own }) => !seen.includes(name) && scales(own, [...seen, name]),
        ),
    );

  const fixed = (declaration: Declaration, seen: ReadonlyArray<string>): Array<Declaration> => {
    if (seen.includes(declaration.at + declaration.name) || scales(declaration.value, [])) {
      return [];
    }

    const known = [...seen, declaration.at + declaration.name];

    return [
      ...(FIXED_LENGTH.test(declaration.value) ? [declaration] : []),
      ...definitionsOf(declaration.value).flatMap((definitions) =>
        definitions.flatMap((definition) => fixed(definition, known)),
      ),
    ];
  };

  const uses = rules
    .flatMap(({ declarations }) => declarations)
    .filter(({ name }) => /^font(?:-size)?$/u.test(name));
  const found = new Map(
    uses
      .toReversed()
      .flatMap((use) => fixed(use, []).map((source) => [source.at + source.name, { source, use }])),
  );

  return [...found.values()].map(({ source: { at, name, value }, use }) => [
    at,
    `${name}: ${value}`,
    `the text of ${use.at} stays the same size when the reader sets a larger font in the browser. Write it in rem`,
  ]);
};

const CHECKS: ReadonlyArray<Check> = [
  lostState,
  fixedTextSize,
  hiddenOverflow,
  plainVh,
  fadedTheme,
  looseScroller,
  forcedGround,
  vanishingMark,
  lostOverride,
  pressedWhileDisabled,
];

const markupProblems = ({ path, text }: Source): Array<string> =>
  UTILITIES.flatMap(([utility, message]) =>
    [...text.matchAll(utility)].map(
      ({ 0: found, index }) =>
        `${path}:${String(text.slice(0, index).split("\n").length)}: ${found}: ${message}`,
    ),
  );

export function cssProblems(
  sheets: ReadonlyArray<Source>,
  markup: ReadonlyArray<Source>,
): Array<string> {
  const rules = sheets.flatMap((sheet) => sheetRulesOf(sheet));

  return [
    ...CHECKS.flatMap((check) => rules.flatMap((rule) => check(rule, rules))).map(
      ([at, subject, message]) => `${at}: ${subject}: ${message}`,
    ),
    ...markup.flatMap((component) => markupProblems(component)),
  ];
}
