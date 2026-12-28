const BUILD = String.raw`(?<![\w-])(?:(?:[^\s"']*/)?vite build|cf build|(?:docker|podman)(?: buildx)? build|(?:pnpm|npm|yarn)(?: -[\w-]+(?:[ =][\w./-]+)?)* (?:run )?build(?::[\w-]+)?|(?:[^\s"']*/)?[\w-]*build[\w-]*\.sh)(?![\w-])`;

const TEST = String.raw`(?:(?<![\w-])test\s+|\[\[?\s+)`;
const LOOKUP = String.raw`(?:ls|stat|find|compgen|grep\s+-\w*q\w*|(?:docker|podman)\s+(?:(?:image|manifest)\s+)?(?:inspect|exists))(?![\w-])`;
const MISSING = new RegExp(
  String.raw`!\s*(?:${TEST}-[defsrwxLh]\s|(?<![\w-])${LOOKUP})|${TEST}!\s*-[defsrwxLh]\s|${TEST}-z\s+"?\$\((?:ls|find|compgen|stat)\b`,
  "u",
);
const PRESENT = new RegExp(
  String.raw`${TEST}-[defsrwxLh]\s|${TEST}-n\s+"?\$\((?:ls|find|compgen|stat)\b|${TEST}[^\]]*\s-(?:nt|ot)\s|(?<![\w-])${LOOKUP}`,
  "u",
);
const STATEMENT = /(?:[^\n;]|;;)+/gu;
const OPENS_IF = /(?:^\s*|["'(]\s*|\brun:\s*)(?<word>if|elif)\s+(?<test>.*)$/u;
const OPENS_GROUP = /^(?<test>.*?)(?<operator>\|\||&&)\s*[{(](?![({])(?<rest>.*)$/u;
const BEFORE_BUILD = /(?<operator>\|\||&&)\s*(?:\(\s*)?(?:(?:exec|command|env)\s+|\w+=\S*\s+)*$/u;
const LEAVES = /(?<![\w-])(?:exit|return)(?:\s+0)?\s*["'}]?\s*$/u;
const LEAVES_AFTER = /(?<operator>\|\||&&)\s*\{?\s*(?:exit|return)(?:\s+0)?\s*["'}]?\s*$/u;
const PRINTED =
  /(?:^\s*["']?|&&|\|\||\||\{|\b(?:then|do|else)\b|\brun:|=\s*["']{1,2}|":\s*")\s*(?:echo|printf|log|say|die|fail|warn|note|grep|sed)(?![\w-])(?:\s+-\w+)*\s+(?:"(?:(?!\$\()[^"`])*|'[^']*|[^&|;"'`$]*)$/u;
const CONTINUED = /(\|\||&&|(?<!:[ \t]*)\|)(?:[ \t]*\n)+/gu;
const STATUS = /\bstatus\s*=\s*(?:''|")(?<test>[^\n]*)/u;

type Result = "missing" | "present" | null;

interface Frame {
  readonly kind: "group" | "if";
  result: Result;
  branch: "other" | "taken";
  readonly taken: Array<number>;
  readonly other: Array<number>;
  leaves: boolean;
}

interface Run {
  readonly frames: Array<Frame>;
  readonly found: Array<number>;
  skipped: boolean;
}

function resultOf(test: string): Result {
  if (MISSING.test(test)) return "missing";

  return PRESENT.test(test) ? "present" : null;
}

function skipsOn(operator: string | undefined, result: Result): boolean {
  return operator === "||" ? result === "present" : result === "missing";
}

function opened(kind: Frame["kind"], result: Result, branch: Frame["branch"]): Frame {
  return { kind, result, branch, taken: [], other: [], leaves: false };
}

function close(run: Run, kind: Frame["kind"]): void {
  const frame = run.frames.at(-1);

  if (frame?.kind !== kind) return;

  run.frames.pop();

  const [ran, passed] =
    frame.result === "present" ? [frame.other, frame.taken] : [frame.taken, frame.other];

  if (frame.result !== null && passed.length === 0 && ran.length > 0) run.found.push(...ran);
  else {
    const parent = run.frames.at(-1);

    parent?.[parent.branch].push(...frame.taken, ...frame.other);
  }

  if (frame.leaves) run.skipped = true;
}

function noteLeaving(run: Run, statement: string): void {
  const chained = LEAVES_AFTER.exec(statement);
  const frame = run.frames.at(-1);

  if (chained !== null) {
    const test = statement.slice(0, chained.index);
    const result = resultOf(test);

    if (result !== null && skipsOn(chained.groups?.["operator"], result)) return;
    if (result !== null) run.skipped = true;
  }

  if (frame === undefined || !LEAVES.test(statement)) return;

  const skipping: Frame["branch"] = frame.result === "present" ? "taken" : "other";

  if (frame.result !== null && frame.branch === skipping) frame.leaves = true;
}

function ranBuilds(statement: string, build: RegExp): ReadonlyArray<number> {
  return Array.from(statement.matchAll(build), ({ index }) => index).filter(
    (index) => !PRINTED.test(statement.slice(0, index)),
  );
}

function noteBuilds(run: Run, statement: string, at: number, build: RegExp): void {
  for (const index of ranBuilds(statement, build)) {
    const before = BEFORE_BUILD.exec(statement.slice(0, index));
    const result = before === null ? null : resultOf(statement.slice(0, before.index));
    const frame = run.frames.at(-1);
    const where = at + index;

    if (run.skipped || (result !== null && skipsOn(before?.groups?.["operator"], result))) {
      run.found.push(where);
    } else frame?.[frame.branch].push(where);
  }
}

function read(run: Run, statement: string, at: number, build: RegExp): void {
  const [word = ""] = /^\s*(?:then|else|do)\b/u.exec(statement) ?? [];
  const rest = statement.slice(word.length);
  const inner = at + word.length;
  const top = run.frames.at(-1);
  const conditional = OPENS_IF.exec(rest);
  const group = conditional === null ? OPENS_GROUP.exec(rest) : null;

  if (word.trim() === "else" && top?.kind === "if") top.branch = "other";

  if (conditional !== null) {
    const result = resultOf(conditional.groups?.["test"] ?? "");

    if (conditional.groups?.["word"] === "if") run.frames.push(opened("if", result, "taken"));
    else if (top !== undefined) top.result ??= result;

    return;
  }

  if (group !== null) {
    const operator = group.groups?.["operator"];
    const body = group.groups?.["rest"] ?? "";
    const result = resultOf(group.groups?.["test"] ?? "");

    run.frames.push(opened("group", result, operator === "||" ? "other" : "taken"));
    read(run, body, inner + rest.length - body.length, build);

    return;
  }

  if (/^\s*fi\b/u.test(rest)) {
    close(run, "if");
    return;
  }
  if (/^\s*[})]/u.test(rest)) {
    close(run, "group");
    return;
  }

  noteBuilds(run, rest, inner, build);
  noteLeaving(run, rest);

  if (/[})]["',]*\s*$/u.test(rest) && !/[({]/u.test(rest)) close(run, "group");
}

function buildsOf(text: string): RegExp {
  const functions = Array.from(
    text.matchAll(
      /^\s*(?:function )?(?<name>[\w-]+)\s*\(\)\s*\{(?<body>[^\n]*\}|[\s\S]*?\n\s*\})/gmu,
    ),
  )
    .filter(({ groups }) =>
      (groups?.["body"] ?? "")
        .split(/[\n;]/u)
        .some((line) => ranBuilds(line, new RegExp(BUILD, "gu")).length > 0),
    )
    .map(({ groups }) => String.raw`(?<![\w-])${groups?.["name"] ?? ""}(?![\w-]|\s*\()`);

  return new RegExp([BUILD, ...functions].join("|"), "gu");
}

function skippedByStatus(unit: string, build: RegExp): ReadonlyArray<number> {
  const status = STATUS.exec(unit);

  if (status === null || resultOf(status.groups?.["test"] ?? "") === null) return [];

  return unit.search(build) === -1 ? [] : [status.index];
}

export function conditionalBuilds(
  text: string,
  starts: ReadonlyArray<number>,
): ReadonlyArray<number> {
  const shown = text
    .replaceAll(/^[ \t]*(?:#|-? ?if:)[^\n]*/gmu, (line) => " ".repeat(line.length))
    .replaceAll(/(?<=(?:\|\||&&|\|)[ \t]*)#[^\n]*/gu, (comment) => " ".repeat(comment.length))
    .replaceAll(CONTINUED, (found, operator: string) => operator.padEnd(found.length));
  const build = buildsOf(shown);

  return starts.flatMap((start, order) => {
    const unit = shown.slice(start, starts[order + 1]);
    const run: Run = { frames: [], found: [], skipped: false };

    for (const match of unit.matchAll(STATEMENT)) {
      read(run, match[0], start + match.index, build);
    }

    return [...run.found, ...skippedByStatus(unit, build).map((index) => start + index)];
  });
}
