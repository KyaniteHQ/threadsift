import { sequence } from "../sample-instance/sequence.ts";
import {
  asked,
  callOf,
  findingAt,
  inject,
  load,
  onScreen,
  open,
  rest,
  settledWithout,
  subjects,
} from "./act-stage.ts";
import type { Crew, Stage } from "./act-stage.ts";
import type { Form, Looked } from "./page/act.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const NARROW = { width: 390, height: 844 };
const WIDE = { width: 1920, height: 1080 };
const SESSION = "/api/session";
const FILES = "/api/files/";
const LOOK_READ = "/api/settings/look";
const DRAWS_AT_ONCE = "/";
const TYPED = "zzqqxxzzqqxx";
const MOST_READS = 3;
const HELD_MS = 3000;
const SEARCH_MS = 1000;
const LOOK_AGAIN_MS = 25;

interface Seen {
  named: number;
  rightToLeft: number;
  paragraphs: number;
  scrolled: number;
  labels: number;
  searches: number;
  forms: number;
  sends: number;
  fields: number;
  held: number;
  readonly notAsked: Array<string>;
  blankForLook: number;
  headed: number;
  opened: number;
}

interface Loading {
  readonly crew: Crew;
  readonly screen: WalkScreen;
  readonly stage: Stage;
  readonly found: Array<Finding>;
  readonly seen: Seen;
  readonly claimed: Set<string>;
}

const add = ({ found, screen }: Loading, rule: string, what: string) => {
  found.push(findingAt(screen, rule, what));
};

function claim({ claimed }: Loading, key: string): boolean {
  const isNew = !claimed.has(key);

  claimed.add(key);

  return isNew;
}

const report = (loading: Loading, { found }: Looked) => {
  for (const [rule, what] of found) add(loading, rule, what);
};

async function resize(stage: Stage, size: { width: number; height: number }) {
  await stage.visit.page.setViewportSize(size);
  await rest(stage);
}

async function searched(stage: Stage, end: number): Promise<void> {
  if (stage.reads.length === 0 && Date.now() < end) {
    await stage.visit.page.waitForTimeout(LOOK_AGAIN_MS);
    await searched(stage, end);

    return;
  }

  await rest(stage);
}

async function drawnFaults(loading: Loading): Promise<void> {
  const { seen, stage } = loading;
  const { page, size } = stage.visit;
  const headings = await page.evaluate(() => window.actCheck.headings());

  seen.headed += headings.pages;
  seen.opened += headings.opened;

  for (const heading of headings.untitled) {
    add(loading, "untitled", `the window title does not name the page headed "${heading}"`);
  }

  const names = await page.evaluate(() => window.actCheck.names());
  const rightToLeft = await page.evaluate(() => window.actCheck.rightToLeft());
  const scrolls = () => page.evaluate(() => window.actCheck.focusScrolls());
  const wideScrolls = await scrolls();

  await resize(stage, NARROW);

  const narrowScrolls = await scrolls();

  await resize(stage, WIDE);

  const lines = await page.evaluate(() => window.actCheck.longLines());

  await resize(stage, size);

  for (const looked of [names, rightToLeft, wideScrolls, narrowScrolls, lines]) {
    report(loading, looked);
  }

  seen.named += names.seen;
  seen.rightToLeft += rightToLeft.seen;
  seen.scrolled += wideScrolls.seen + narrowScrolls.seen;
  seen.paragraphs += lines.seen;

  stage.reads.length = 0;

  const searches = await page.evaluate(() => window.actCheck.searches());

  seen.searches += searches;

  if (searches > 0) await searched(stage, Date.now() + SEARCH_MS);

  const groups = await page.evaluate(() => window.actCheck.emptyGroups());

  seen.labels += groups.seen;

  if (searches > 0) report(loading, groups);
}

async function refusalFaults(
  loading: Loading,
  { at, checksItself, heading, required }: Form,
  nth: number,
  isBlank: boolean,
): Promise<void> {
  const { stage } = loading;
  const { page } = stage.visit;
  const states = () => page.evaluate((form) => window.actCheck.fieldStates(form), at);

  await open(stage);

  const isFilled = await page.evaluate(
    ([form, field, blank]) => window.actCheck.fillForm(form, field, blank),
    [at, nth, isBlank] as const,
  );

  await rest(stage);

  const before = await states();
  const said = await page.evaluate(() => window.actCheck.shownLines());
  const background = new Set(asked(stage.writes).map((write) => callOf(write)));

  await page.evaluate(() => window.actCheck.spokeNatively());
  stage.writes.length = 0;

  const isSubmitted =
    isFilled && (await page.evaluate((form) => window.actCheck.submitForm(form), at));
  const what = `"${required[nth] ?? ""}" in the form under "${heading}"`;
  const empty = isBlank ? "only spaces in" : "nothing in";

  if (!isSubmitted) {
    add(loading, "required-said", `the walk cannot send ${what}`);

    return;
  }

  await rest(stage);
  loading.seen.sends += 1;

  const write = asked(stage.writes).find((each) => !background.has(callOf(each)));

  if (write !== undefined) {
    add(
      loading,
      isBlank ? "blank-required" : "required-said",
      `sending with ${empty} ${what} sends ${callOf(write)}`,
    );

    return;
  }

  const after = await states();
  const own = await page.evaluate(([form, field]) => window.actCheck.stateOf(form, field), [
    at,
    nth,
  ] as const);
  const marked = after.filter(({ invalid }) => invalid);
  const sent = `sending with ${empty} ${what} sends nothing`;
  const rule = isBlank ? "blank-required" : "required-said";

  if (marked.some(({ texts }) => texts.length === 0)) {
    add(loading, "required-said", `${sent} and marks a field with no text tied to it`);
  } else if (own?.invalid !== true && marked.length > 0) {
    add(loading, rule, `${sent} and marks another field instead`);
  } else if (marked.length === 0) {
    const lines = await page.evaluate(() => window.actCheck.shownLines());
    const isSaid =
      (checksItself && (await page.evaluate(() => window.actCheck.spokeNatively()))) ||
      (!isBlank && lines.some((line) => !said.includes(line)));

    if (!isSaid) add(loading, rule, `${sent} and marks no field`);
  }

  for (const [index, field] of after.entries()) {
    const earlier = before[index] ?? field;
    const isLost =
      earlier.texts.some((text) => !field.texts.join(" ").includes(text)) ||
      earlier.help.some((text) => !field.help.join(" ").includes(text));

    if (field.invalid && isLost) {
      add(loading, "help-kept", `the refusal of ${what} takes the help of "${field.name}" away`);
    }
  }
}

async function formFaults(loading: Loading, forms: ReadonlyArray<Form>): Promise<void> {
  const own = forms.filter(({ heading, required }) =>
    claim(loading, `form ${heading} ${required.join(" ")}`),
  );

  loading.seen.forms += own.length;
  await sequence(own, (form) =>
    sequence([...form.required.keys()], async (nth) => {
      await refusalFaults(loading, form, nth, false);
      if (form.spaced[nth] !== true) await refusalFaults(loading, form, nth, true);
    }),
  );
}

async function typingFaults(loading: Loading, fields: ReadonlyArray<string>): Promise<void> {
  const { seen, stage } = loading;
  const { page } = stage.visit;
  const own = [...fields.entries()].filter(([, name]) => claim(loading, `typed ${name}`));

  seen.fields += own.length;
  await sequence(own, async ([nth, name]) => {
    await page.evaluate((field) => {
      window.actCheck.focusField(field);
    }, nth);
    stage.reads.length = 0;
    await page.keyboard.type(TYPED);
    await rest(stage);

    const worst = Map.groupBy(stage.reads, (path) => path.replaceAll(/\d+/gu, "0"));

    for (const [path, reads] of worst) {
      if (reads.length > MOST_READS) {
        add(
          loading,
          "typing-reads",
          `typing ${String(TYPED.length)} letters into ${name} reads ${path} ${String(reads.length)} times`,
        );
      }
    }
  });
}

async function isDrawnWithout(stage: Stage, path: string): Promise<boolean | null> {
  stage.held = path;
  await load(stage, stage.visit.path);
  await inject(stage);

  return drawsMain(stage, path, Date.now() + HELD_MS);
}

async function drawsMain(stage: Stage, path: string, end: number): Promise<boolean | null> {
  const { page } = stage.visit;
  const isAsked = () => [...stage.unanswered.values()].includes(path);

  if (isAsked() && (await page.evaluate(() => window.actCheck.hasMain()))) return true;

  const isWaiting = [...stage.unanswered.values()].some((each) => each !== path);

  if (!isWaiting || Date.now() > end) {
    await settledWithout(stage);

    return isAsked() ? page.evaluate(() => window.actCheck.hasMain()) : null;
  }

  await page.waitForTimeout(LOOK_AGAIN_MS);

  return drawsMain(stage, path, end);
}

const kindOfPage = ({ path }: WalkScreen) => new URL(path, "http://walk").pathname.split("/")[1];

async function heldFaults(loading: Loading, reads: ReadonlyArray<string>): Promise<void> {
  const { screen, seen, stage } = loading;
  const own = reads.filter((path) =>
    claim(loading, `held ${kindOfPage(screen) ?? ""} ${path.replaceAll(/\d+/gu, "0")}`),
  );

  await sequence(own, async (path) => {
    const isDrawn = await isDrawnWithout(stage, path);

    if (isDrawn === null) {
      seen.notAsked.push(path);

      return;
    }

    seen.held += 1;

    if (isDrawn) return;

    if (path === LOOK_READ && screen.path !== DRAWS_AT_ONCE) {
      seen.blankForLook += 1;

      return;
    }

    add(
      loading,
      "held-read",
      `the page has no main part while GET ${path.replaceAll(/\d+/gu, "0")} is unanswered`,
    );
  });
  stage.held = null;
}

async function screenFaults(loading: Loading): Promise<void> {
  const { stage } = loading;
  const { page } = stage.visit;

  await open(stage);

  const reads = [...new Set(stage.reads)].filter(
    (path) => path !== SESSION && !path.startsWith(FILES),
  );
  const hasMain = await page.evaluate(() => window.actCheck.hasMain());
  const forms = await page.evaluate(() => window.actCheck.forms());
  const fields = await page.evaluate(() => window.actCheck.typedFields());

  await drawnFaults(loading);
  await typingFaults(loading, fields);
  await formFaults(loading, forms);

  if (hasMain) await heldFaults(loading, reads);
}

export async function loadFaults(
  crew: Crew,
): Promise<{ findings: ReadonlyArray<Finding>; notAsked: ReadonlyArray<string> }> {
  const claimed = new Set<string>();
  const seen: Seen = {
    named: 0,
    rightToLeft: 0,
    paragraphs: 0,
    scrolled: 0,
    labels: 0,
    searches: 0,
    forms: 0,
    sends: 0,
    fields: 0,
    held: 0,
    notAsked: [],
    blankForLook: 0,
    headed: 0,
    opened: 0,
  };
  const found = await Promise.all(
    crew.screens.map((screen) =>
      onScreen(crew, screen, async (stage) => {
        const loading: Loading = { crew, screen, stage, found: [], seen, claimed };

        await screenFaults(loading);

        return loading.found;
      }),
    ),
  );
  const empty = [
    subjects("label-in-name", seen.named, "named control"),
    subjects("left-to-right", seen.rightToLeft, "stored right-to-left text"),
    subjects("long-line", seen.paragraphs, "paragraph"),
    subjects("focus-scrolls", seen.scrolled, "control in a scrolled page"),
    subjects("empty-group", Math.min(seen.labels, seen.searches), "search field and group label"),
    subjects("required-said", seen.sends, "form with a required field to send"),
    subjects("typing-reads", seen.fields, "text field"),
    subjects("held-read", seen.held, "read to hold"),
    subjects("untitled", seen.headed, "page heading"),
    subjects("untitled", seen.opened, "heading of something opened"),
    subjects("held-read-exception", seen.blankForLook, "page that still waits for the Look"),
  ];

  process.stdout.write(`Loaded: ${JSON.stringify(seen)}.\n`);

  return { findings: [...found.flat(), ...empty.flat()], notAsked: seen.notAsked };
}
