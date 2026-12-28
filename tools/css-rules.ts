import { compoundsOf, listOf, partsOf, sheetRulesOf, variantsOf } from "./css-sheet.ts";
import type { Declaration, SheetRule, Source } from "./css-sheet.ts";

type Finding = readonly [at: string, subject: string, message: string];
type Check = (rule: SheetRule, rules: ReadonlyArray<SheetRule>) => Array<Finding>;

const FORCED = /forced-colors:\s*active/u;
const PSEUDO_BOX = /::(?:before|after)$/u;
const PSEUDO_ELEMENT = /::?(?:before|after)\b/u;
const SCROLLS = /\b(?:auto|scroll)\b/u;
const PLAIN_VH = /(?<![\w.-])\d*\.?\d+vh\b/iu;
const FADES_THEME = /^(?:all|background(?:-color)?|color|fill|stroke)$/u;
const TIMING =
  /^(?:var\(--(?:dur|ease)|[-+]?\.?\d|calc\(|ease|linear|cubic-bezier|step|allow-discrete$|normal$)/u;
const HIDES = /^overflow(?:-(?:x|y|block|inline))?$/u;
const REPAINTS = /^(?:background|border|outline|box-shadow|content|display|forced-color-adjust)\b/u;
const SYSTEM_GROUND =
  /\b(?:ActiveText|ButtonText|CanvasText|Highlight|LinkText|Mark|SelectedItem)\b/u;
const GROUND = /^(?:none|transparent)$|\b(?:gradient|url)\(|^var\(--(?:bg|surface|topic)\b/u;
const HOLDS_CHILDREN = /^(?:contain|transform|will-change)$/u;
const PLACED = /^(?:relative|absolute|fixed|sticky)$/u;
const PRESSED = /:(?:hover|active)\b/u;
const HOVERED = /:hover\b/u;
const FOCUSED_WHILE_UNHOVERED = [
  /:focus(?:-visible|-within)?\b/u,
  /:not\(\s*:has\([^()]*:hover\b/u,
];
const VARIABLE_USE = /var\(\s*(?<name>--[\w-]+)\s*(?:,\s*(?<fallback>[^)]*))?\)/u;
const HIDDEN_AS: ReadonlyArray<readonly [property: RegExp, hidden: RegExp]> = [
  [/^display$/u, /^none\b/u],
  [/^visibility$/u, /^(?:hidden|collapse)\b/u],
  [/^content-visibility$/u, /^hidden\b/u],
  [/^opacity$/u, /^0(?:\.0+)?%?$/u],
  [/^clip-path$/u, /^inset\(\s*(?:50|100)%/u],
  [/^(?:max-)?(?:height|width|block-size|inline-size)$/u, /^0(?:px|rem|em)?$/u],
  [/^scale$/u, /^0$/u],
  [/^transform$/u, /scale\(\s*0\s*\)/u],
];
const CSS_ESCAPE = /\\(?<code>[\da-f]{1,6})\s?/giu;
const LITERAL_CONTENT = /^(?:"[^"]*"|'[^']*')$/u;
const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const KEEPS_ITS_ROOM = /^(?:visibility|opacity)$/u;
const TAKEN_OUT = /^(?:absolute|fixed)\b/u;
const SIBLING_HOVERED = /:has\([^()]*:hover\b/u;
const UNHOVERED = /:not\(\s*:hover\s*\)/u;
const STATES =
  /:(?:is|not|where|has)\((?:[^()]|\([^()]*\))*\)|:(?:hover|focus-visible|focus-within|focus|active)\b/gu;
const OPENED =
  /\.(?:active|expanded|on|open|shown)\b|:checked|\[(?:aria-(?:expanded|pressed|selected|checked)|data-(?:state|selected|active|open|expanded))(?:="(?!false)[^"\]]*")?\]/u;
const NO_CONTENT = /^(?:none|normal|""|'')$/u;
const EMPTY_CONTENT = /^(?:""|'')$/u;
const OFF_WAYS = [
  { off: /:disabled/u, guard: /:(?:disabled|enabled)\b/u },
  { off: /\[aria-disabled/u, guard: /\[aria-disabled/u },
] as const;
const [OFF_NATIVE] = OFF_WAYS;
const NATIVE_CONTROL = /^(?:button|input|select|textarea)\b/u;
const REDUCED = /prefers-reduced-motion:\s*reduce/u;
const MOTION = /^(?<kind>animation|transition)(?:-name|-duration|-property)?$/u;
const STILL = /^(?:none|0m?s)$/u;
const SPECIFIC = /[.#[]|(?<!:):(?!:|where\()/gu;
const WHERE = /:where\((?:[^()]|\([^()]*\))*\)/gu;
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

const subjectKey = (selector: string) => {
  const subject = subjectOf(selector);

  return [...classesIn(subject), PSEUDO_ELEMENT.exec(subject)?.[0] ?? ""].join(".");
};

function appliesWith(other: SheetRule, rule: SheetRule, selector: string): boolean {
  if (!other.conditions.every((condition) => rule.conditions.includes(condition))) return false;

  const candidates = other.selectors.flatMap((candidate) => variantsOf(candidate));

  return variantsOf(selector).every((variant) => {
    const parts = partsIn(variant);
    const subject = classesIn(subjectOf(variant));

    return candidates.some((candidate) => {
      const wanted = classesIn(subjectOf(candidate));

      return (
        (wanted.length === 0) === (subject.length === 0) &&
        wanted.every((name) => subject.includes(name)) &&
        [...partsIn(candidate)].every((part) => parts.has(part))
      );
    });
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

function fades(name: string, item: string): boolean {
  const [property = "all"] =
    name === "transition"
      ? partsOf(item, (char) => char === " ").filter((part) => !TIMING.test(part))
      : [item];

  return FADES_THEME.test(property);
}

const fadedTheme: Check = (rule) =>
  rule.declarations.flatMap((declaration) =>
    /^transition(?:-property)?$/u.test(declaration.name) &&
    listOf(declaration.value).some((item) => fades(declaration.name, item))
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

  const others = rules.filter(
    ({ path, conditions }) =>
      path === rule.path &&
      conditions.length < rule.conditions.length &&
      conditions.every((condition) => rule.conditions.includes(condition)),
  );

  return rule.declarations.flatMap((declaration) => {
    const winner = others
      .filter(({ selectors }) => selectors.some((selector) => rule.selectors.includes(selector)))
      .flatMap(({ declarations }) => declarations)
      .find(({ name, order }) => order > declaration.order && setsAgain(name, declaration.name));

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

const specificityOf = (selector: string) =>
  (selector.replaceAll(WHERE, "").match(SPECIFIC) ?? []).length;

const movesOf = ({ declarations }: SheetRule, kind: string) =>
  declarations.find(
    ({ name, value }) => MOTION.exec(name)?.groups?.["kind"] === kind && !STILL.test(value),
  );

const defeatedStillness: Check = (rule, rules) => {
  if (!rule.conditions.some((condition) => REDUCED.test(condition))) return [];

  return rule.declarations.flatMap((declaration) => {
    const kind = MOTION.exec(declaration.name)?.groups?.["kind"];

    if (kind === undefined || !STILL.test(declaration.value)) return [];

    return rule.selectors.flatMap((selector) => {
      const subject = partsIn(subjectOf(selector));
      const own = specificityOf(selector);

      return rules.flatMap((other) => {
        const move = other.conditions.some((condition) => condition.includes("reduced-motion"))
          ? undefined
          : movesOf(other, kind);
        const wins = other.selectors.some((candidate) => {
          const parts = partsIn(subjectOf(candidate));
          const lead = specificityOf(candidate) - own;

          return (
            [...subject].every((part) => parts.has(part)) &&
            (lead > 0 || (lead === 0 && other.path !== rule.path))
          );
        });

        return move === undefined || !wins
          ? []
          : [
              valueFinding(
                other,
                move,
                `still moves for a reader who asked for less motion, because ${declaration.at} is weaker or in another stylesheet. Move this into @media (prefers-reduced-motion: no-preference)`,
              ),
            ];
      });
    });
  });
};

const pressedWhileDisabled: Check = (rule, rules) => {
  if (!rule.selectors.some((selector) => PRESSED.test(selector))) return [];

  const waysOff = OFF_WAYS.map(({ guard, off }) => ({
    guard,
    off,
    names: new Set(
      rules.flatMap(({ selectors }) =>
        selectors
          .flatMap((selector) => compoundsOf(selector))
          .flatMap((compound) =>
            off.test(compound.replaceAll(/:not\(.*\)/gu, "")) ? classesIn(compound) : [],
          ),
      ),
    ),
  }));

  return rule.selectors.flatMap((selector) => {
    const missed = compoundsOf(selector)
      .filter((compound) => PRESSED.test(compound))
      .flatMap((compound) =>
        waysOff.filter(
          ({ guard, names, off }) =>
            !guard.test(selector) &&
            ((off === OFF_NATIVE.off && NATIVE_CONTROL.test(compound)) ||
              classesIn(compound).some((name) =>
                [...names].some((base) => name === base || name.startsWith(`${base}-`)),
              )),
        ),
      );

    return missed.length === 0
      ? []
      : [
          ruleFinding(
            { ...rule, selectors: [selector] },
            "also answers the pointer while the control is disabled. Add :not(:disabled, [aria-disabled])",
          ),
        ];
  });
};

const resolved = (value: string, rules: ReadonlyArray<SheetRule>): Array<string> => {
  const use = VARIABLE_USE.exec(value)?.groups;

  if (use === undefined) return [value];

  const own = rules.flatMap(({ declarations, selectors }) =>
    selectors.some((selector) => HOVERED.test(selector))
      ? []
      : declarations.filter(({ name }) => name === use["name"]).map((each) => each.value),
  );
  const fallback = use["fallback"]?.trim();

  return [...own, ...(fallback === undefined ? [] : [fallback])];
};

function isHiddenBy(
  { name, value }: Declaration,
  property: string,
  rules: ReadonlyArray<SheetRule>,
): boolean {
  const hidden = HIDDEN_AS.find(([each]) => each.test(property))?.[1];

  return (
    name === property &&
    hidden !== undefined &&
    resolved(value, rules).some((each) => hidden.test(each))
  );
}

const declaredAs = (rules: ReadonlyArray<SheetRule>, name: string) =>
  rules.flatMap(({ declarations }) =>
    declarations.filter((declaration) => declaration.name === name).map((each) => each.value),
  );

const usesVariable = (value: string, name: string) =>
  new RegExp(`var\\(\\s*${name}(?![\\w-])`, "u").test(value);

function unhidesThroughVariable(
  rule: SheetRule,
  selector: string,
  { name, value }: Declaration,
  atRest: ReadonlyArray<SheetRule>,
  rules: ReadonlyArray<SheetRule>,
): boolean {
  const resting = rules.filter(({ selectors }) => !selectors.some((each) => HOVERED.test(each)));

  return resting.some((consumer) =>
    consumer.declarations.some((use) => {
      const uses = usesVariable(use.value, name);
      const isSameElement = consumer.selectors.some((own) =>
        appliesWith({ ...consumer, selectors: [own] }, rule, selector),
      );
      const overridesIt =
        !isSameElement &&
        consumer.selectors.every((own) =>
          resting.some(
            (other) =>
              valueOf(other, name) !== undefined &&
              appliesWith(other, { ...consumer, selectors: [own] }, own),
          ),
        );

      if (!uses || overridesIt) return false;

      const fallback = VARIABLE_USE.exec(use.value)?.groups?.["fallback"]?.trim();
      const given = isSameElement ? declaredAs(atRest, name) : declaredAs(resting, name);
      const before = given.length === 0 && fallback !== undefined ? [fallback] : given;
      const isHidden = (each: string) => isHiddenBy({ ...use, value: each }, use.name, rules);

      return (
        before.some((each) => isHidden(each)) &&
        !resolved(value, rules).some((each) => isHidden(each))
      );
    }),
  );
}

function opensByState(
  selector: string,
  { name, value }: Declaration,
  rules: ReadonlyArray<SheetRule>,
): boolean {
  const subject = classesIn(subjectOf(selector));

  return rules.some(
    (other) =>
      valueOf(other, name) === value &&
      other.selectors
        .flatMap((each) => variantsOf(each))
        .some(
          (opened) =>
            !HOVERED.test(opened) &&
            OPENED.test(opened) &&
            classesIn(subjectOf(opened)).join(".") === subject.join("."),
        ),
  );
}

const hasPositiveHover = (selector: string) => HOVERED.test(withoutNegations(selector));

function withoutNegations(selector: string): string {
  const at = selector.indexOf(":not(");

  if (at < 0) return selector;

  let depth = 1;
  let end = at + ":not(".length;

  while (depth > 0 && end < selector.length) {
    const char = selector.charAt(end);

    if (char === "(") depth++;
    if (char === ")") depth--;
    end++;
  }

  return withoutNegations(selector.slice(0, at) + selector.slice(end));
}

function takesTurnsWithFocus(
  selector: string,
  { name, value }: Declaration,
  rules: ReadonlyArray<SheetRule>,
): boolean {
  const subject = subjectKey(selector);

  return rules.some(
    (other) =>
      valueOf(other, name) === value &&
      other.selectors.some(
        (partner) =>
          FOCUSED_WHILE_UNHOVERED.every((part) => part.test(partner)) &&
          !hasPositiveHover(partner) &&
          subjectKey(partner) === subject,
      ),
  );
}

const bareSubject = (selector: string) => subjectOf(selector).replaceAll(STATES, "");

function yieldsToHoveredSibling(
  rule: SheetRule,
  selector: string,
  { name }: Declaration,
  rules: ReadonlyArray<SheetRule>,
): boolean {
  return rules
    .slice(rules.indexOf(rule) + 1)
    .some(
      (other) =>
        other.conditions.every((condition) => rule.conditions.includes(condition)) &&
        other.declarations.some((hiding) => isHiddenBy(hiding, name, rules)) &&
        other.selectors.some(
          (partner) =>
            SIBLING_HOVERED.test(withoutNegations(partner)) &&
            UNHOVERED.test(subjectOf(partner)) &&
            bareSubject(partner) === bareSubject(selector),
        ),
    );
}

const isWordless = (content: string) =>
  LITERAL_CONTENT.test(content) &&
  !WORD_CHARACTER.test(
    content.replaceAll(CSS_ESCAPE, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    ),
  );

function isMarkInItsOwnRoom(
  selector: string,
  { name }: Declaration,
  atRest: ReadonlyArray<SheetRule>,
): boolean {
  const contents = declaredAs(atRest, "content");

  return (
    PSEUDO_ELEMENT.test(selector) &&
    KEEPS_ITS_ROOM.test(name) &&
    contents.length > 0 &&
    contents.every((content) => isWordless(content)) &&
    !declaredAs(atRest, "position").some((position) => TAKEN_OUT.test(position))
  );
}

function shownOnHover(
  rule: SheetRule,
  selector: string,
  declaration: Declaration,
  rules: ReadonlyArray<SheetRule>,
): boolean {
  const { name, value } = declaration;
  const atRest = rules.filter(
    (other) =>
      !other.selectors.some((each) => HOVERED.test(each)) && appliesWith(other, rule, selector),
  );
  const isOnPseudo = /::?(?:before|after)\b/u.test(selector);

  if (
    opensByState(selector, declaration, rules) ||
    takesTurnsWithFocus(selector, declaration, rules) ||
    yieldsToHoveredSibling(rule, selector, declaration, rules) ||
    isMarkInItsOwnRoom(selector, declaration, atRest)
  ) {
    return false;
  }

  if (name === "content") {
    return (
      isOnPseudo &&
      !NO_CONTENT.test(value) &&
      !atRest.some((other) => !NO_CONTENT.test(valueOf(other, "content") ?? "none"))
    );
  }

  if (name.startsWith("--")) {
    return unhidesThroughVariable(rule, selector, declaration, atRest, rules);
  }

  if (isOnPseudo && atRest.some((other) => EMPTY_CONTENT.test(valueOf(other, "content") ?? ""))) {
    return false;
  }

  return atRest.some((other) =>
    other.declarations.some(
      (hiding) =>
        isHiddenBy(hiding, name, rules) &&
        !resolved(value, rules).some((each) => isHiddenBy({ ...hiding, value: each }, name, rules)),
    ),
  );
}

const hoverReveal: Check = (rule, rules) =>
  rule.selectors.flatMap((selector) => {
    if (!hasPositiveHover(selector)) return [];

    return rule.declarations.flatMap((declaration) =>
      variantsOf(selector)
        .filter((variant) => hasPositiveHover(variant))
        .some((variant) => shownOnHover(rule, variant, declaration, rules))
        ? [
            valueFinding(
              { ...rule, selectors: [selector] },
              declaration,
              "a pointer alone brings this into view, beside what the keyboard focus shows and never for touch. Show it with kit/Tooltip or from state",
            ),
          ]
        : [],
    );
  });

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

const sizeIn = (value: string) => partsOf(value, (char) => char === "/")[0] ?? "";

const fixedTextSize: Check = (rule, rules) => {
  if (rule !== rules[0]) return [];

  const definitionsOf = (value: string) =>
    [...sizeIn(value).matchAll(VARIABLE)].map(({ groups }) =>
      rules.flatMap(({ declarations }) =>
        declarations.filter(({ name }) => name === groups?.["name"]),
      ),
    );

  const scales = (value: string, seen: ReadonlyArray<string>): boolean =>
    SCALES.test(sizeIn(value)) ||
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
      ...(FIXED_LENGTH.test(sizeIn(declaration.value)) ? [declaration] : []),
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
  defeatedStillness,
  pressedWhileDisabled,
  hoverReveal,
];

const LITERAL = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/gu;

const PARTNERS: ReadonlyArray<readonly [utility: RegExp, partner: RegExp, message: string]> = [
  [
    /(?<![\w-])overflow(?:-y)?-(?:auto|scroll)(?![\w-])/u,
    /(?<![\w-])(?:relative|absolute|fixed|sticky)(?![\w-])/u,
    "scrolls but is not positioned, so an absolutely placed child escapes it. Add relative",
  ],
  [
    /(?<![\w-])overflow(?:-y)?-auto(?![\w-])/u,
    /scrollbar-(?:gutter|width|none)/u,
    "does not say what happens to its width when the scrollbar comes and goes. Add [scrollbar-gutter:stable], or auto when its content stays the same while it is open",
  ],
  [
    /forced-colors:[^\s"'`]*bg-\[?(?:Highlight|Mark|SelectedItem|CanvasText|ButtonText)/u,
    /forced-color-adjust-none/u,
    "is painted under the browser's own backplate in forced colours. Add forced-color-adjust-none",
  ],
];

const OPENED_UTILITY =
  /(?<![\w-])(?:(?:group|peer)-)?(?:data-\[?(?:open|state|selected|active|expanded)[^\s:]*|aria-(?:expanded|pressed|selected|checked)|open):(?:block|inline|inline-block|flex|inline-flex|grid|contents|table|visible|opacity-(?!0(?![\w.]))[\w.[\]%]+)(?![\w-])/u;

const SHOWN_FROM_NOTHING: ReadonlyArray<readonly [utility: RegExp, hidden: RegExp]> = [
  [
    /(?<![\w-])(?:(?:group|peer)-hover(?:\/[\w-]+)?|(?:in-)?\[[^\]\s"'`]*:hover[^\]\s"'`]*\]):(?:(?:before|after):)?(?:block|inline|inline-block|flex|inline-flex|grid|contents|table|visible|content-\[[^\]]*\])(?![\w-])|(?<![\w-])hover:(?:before|after):(?:block|inline|inline-block|flex|inline-flex|grid|visible|content-\[[^\]]*\])(?![\w-])/u,
    /(?:)/u,
  ],
  [
    /(?<![\w-])(?:group|peer)-hover(?:\/[\w-]+)?:opacity-(?!0(?![\w.]))[\w.[\]%]+/u,
    /(?<![\w:-])opacity-0(?![\w.])/u,
  ],
  [/(?<![\w-])hover:opacity-(?!0(?![\w.]))[\w.[\]%]+/u, /(?<![\w:-])opacity-0(?![\w.])/u],
];

const lineIn = (text: string, index: number) => String(text.slice(0, index).split("\n").length);

const markupProblems = ({ path, text }: Source): Array<string> => [
  ...UTILITIES.flatMap(([utility, message]) =>
    [...text.matchAll(utility)].map(
      ({ 0: found, index }) => `${path}:${lineIn(text, index)}: ${found}: ${message}`,
    ),
  ),
  ...[...text.matchAll(LITERAL)].flatMap(({ 0: literal, index }) =>
    PARTNERS.flatMap(([utility, partner, message]) => {
      const found = utility.exec(literal)?.[0];

      return found === undefined || partner.test(literal)
        ? []
        : [`${path}:${lineIn(text, index)}: ${found}: ${message}`];
    }),
  ),
  ...[...text.matchAll(LITERAL)].flatMap(({ 0: literal, index }) =>
    SHOWN_FROM_NOTHING.flatMap(([utility, hidden]) => {
      const found = utility.exec(literal)?.[0];

      return found === undefined || !hidden.test(literal) || OPENED_UTILITY.test(literal)
        ? []
        : [
            `${path}:${lineIn(text, index)}: ${found}: a pointer alone brings this into view. Show it with kit/Tooltip or from state`,
          ];
    }),
  ),
];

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
