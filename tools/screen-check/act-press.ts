import { sequence } from "../sample-instance/sequence.ts";
import {
  asked,
  callOf,
  isHeldForRestore,
  findingAt,
  onScreen,
  open,
  rest,
  subjects,
} from "./act-stage.ts";
import type { Crew, Stage, Write } from "./act-stage.ts";
import type { Entry, Pressable } from "./page/act.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const SIGNS_OUT = "/api/logout";
const SETS_A_VALUE = new Set(["PATCH"]);
const DEEPEST = 4;
const ANNOUNCED_MS = 700;
const REVEALED_MS = 500;
const HURRIES = [5000, 5000, 5000, 5000, 5000];
const KEPT_AND_SENT_AGAIN = "PATCH /api/settings/look";

export interface Kept {
  readonly entries: ReadonlyArray<Entry>;
  readonly passages: ReadonlyArray<string>;
}

export const TYPED_BY_OWNER = "https://typed.example/private-typed-line";
export const PASSAGE = 24;

export interface SignOut {
  readonly screen: WalkScreen;
  readonly chain: ReadonlyArray<string>;
  readonly title: string;
}

interface Tally {
  presses: number;
  writes: number;
  blocked: number;
  refusedForRestore: number;
  typed: number;
  unasked: number;
  keptForLater: number;
}

type Step = Pressable & { readonly times: 1 | 2 };

interface Pressing {
  readonly crew: Crew;
  readonly screen: WalkScreen;
  readonly stage: Stage;
  readonly found: Array<Finding>;
  readonly claimed: Set<string>;
  readonly tally: Tally;
  readonly signOuts: Array<SignOut>;
  isDirty: boolean;
}

const pressables = ({ stage }: Pressing) =>
  stage.visit.page.evaluate(() => window.actCheck.pressables());

async function hurry(stage: Stage): Promise<void> {
  const isWaiting = () => stage.visit.page.evaluate(() => window.actCheck.isHeld());

  if (refused(stage.writes).length === 0 || stage.reads.length === 0) return;

  await sequence(HURRIES, async (ahead) => {
    if (!(await isWaiting())) return;

    await stage.visit.page.clock.runFor(ahead);
    await rest(stage);
  });
}

async function press(pressing: Pressing, key: string, times: 1 | 2): Promise<boolean> {
  const { stage } = pressing;
  const isThere = await stage.visit.page.evaluate(
    ([wanted, count]) => window.actCheck.press(wanted, count),
    [key, times] as const,
  );

  if (isThere) {
    await rest(stage);
    await stage.visit.page.clock.runFor(REVEALED_MS);
    await rest(stage);
    await hurry(stage);
  }

  return isThere;
}

async function fill(pressing: Pressing, key: string, edits = false): Promise<number> {
  const { stage } = pressing;
  const typed = await stage.visit.page.evaluate(
    ([wanted, isEdit]) => window.actCheck.fillBeside(wanted, isEdit),
    [key, edits] as const,
  );

  if (typed > 0) await rest(stage);

  if (typed > 0 && edits) {
    await stage.visit.page.evaluate((wanted) => window.actCheck.fillBeside(wanted, false), key);
    await rest(stage);
  }

  await stage.visit.page.evaluate(() => {
    window.actCheck.noteTyped();
  });

  return typed;
}

async function bringTo(pressing: Pressing, chain: ReadonlyArray<Step>): Promise<boolean> {
  const { stage } = pressing;

  if (pressing.isDirty) await open(stage);
  pressing.isDirty = false;
  stage.refusal = "restore";

  let isThere = true;

  await sequence(chain.slice(0, -1), async ({ key, times }) => {
    pressing.isDirty = true;
    if (!isThere) return;

    await fill(pressing, key);
    isThere = await press(pressing, key, times);
  });

  return isThere;
}

const lines = ({ stage }: Pressing) =>
  stage.visit.page.evaluate(() => window.actCheck.shownLines());

interface Pressed {
  readonly writes: ReadonlyArray<Write>;
  readonly said: ReadonlyArray<string>;
  readonly lost: ReadonlyArray<string>;
  readonly revealed: ReadonlyArray<Pressable>;
  readonly isDead: boolean;
  readonly blocked: boolean;
}

const refused = (writes: ReadonlyArray<Write>) =>
  asked(writes).filter(({ path }) => !path.startsWith(SIGNS_OUT));

async function newlySaid(
  pressing: Pressing,
  before: ReadonlyArray<string>,
  isRefused: boolean,
): Promise<ReadonlyArray<string>> {
  const { page } = pressing.stage.visit;
  const fresh = async () => (await lines(pressing)).filter((line) => !before.includes(line));
  const seen = await fresh();

  if (seen.length > 0 || !isRefused) return seen;

  const heard = () => page.evaluate(() => window.actCheck.heard());

  if ((await heard()).length === 0) await page.waitForTimeout(ANNOUNCED_MS);

  return [...(await fresh()), ...(await heard())];
}

async function fillToPress(
  pressing: Pressing,
  chain: ReadonlyArray<Step>,
  key: string,
): Promise<number | null> {
  const typed = await fill(pressing, key, true);

  if (await pressing.stage.visit.page.evaluate((wanted) => window.actCheck.isThere(wanted), key)) {
    return typed;
  }

  pressing.isDirty = true;

  return (await bringTo(pressing, chain)) ? fill(pressing, key) : null;
}

async function pressAs(
  pressing: Pressing,
  chain: ReadonlyArray<Step>,
  times: 1 | 2,
  refusal: Stage["refusal"],
): Promise<Pressed | null> {
  const { stage } = pressing;
  const control = chain.at(-1);

  if (control === undefined || !(await bringTo(pressing, chain))) return null;

  const typed = await fillToPress(pressing, chain, control.key);

  if (typed === null) return null;

  const blocked = await stage.visit.page.evaluate(
    (wanted) => window.actCheck.isBlocked(wanted),
    control.key,
  );

  const before = await lines(pressing);
  const known = new Set(await stage.visit.page.evaluate(() => window.actCheck.shapes()));
  const { pathname } = new URL(stage.visit.page.url());

  stage.refusal = refusal;
  stage.writes.length = 0;
  stage.reads.length = 0;

  if (!(await press(pressing, control.key, times))) return null;

  const writes = [...stage.writes];
  const hadEffect = await stage.visit.page.evaluate(() => window.actCheck.hadEffect());
  const lost =
    refused(writes).length > 0
      ? await stage.visit.page.evaluate(() => window.actCheck.lostTyping())
      : [];
  const isAnswerDue = refused(writes).some((write) => callOf(write) !== KEPT_AND_SENT_AGAIN);
  const after = await newlySaid(pressing, before, isAnswerDue);
  const isDead = writes.length === 0 && stage.reads.length === 0 && !hadEffect;
  const stayed = new URL(stage.visit.page.url()).pathname === pathname;
  const signedOut = writes.some(({ path }) => path.startsWith(SIGNS_OUT));
  const revealed =
    stayed && !isDead && !signedOut
      ? (await pressables(pressing)).filter(({ shape }) => !known.has(shape))
      : [];

  pressing.tally.presses += 1;
  pressing.tally.typed += refused(writes).length > 0 ? typed : 0;
  pressing.isDirty = pressing.isDirty || !isDead;

  return { writes, lost, revealed, isDead, blocked, said: after };
}

const stateOf = ({ blocked, component }: Pressable) =>
  blocked ? `${component} blocked` : component;

const claim = (
  claimed: Set<string>,
  controls: ReadonlyArray<Pressable>,
  { opener = "", screen = "" } = {},
) =>
  controls.filter((control) => {
    const state = control.perScreen ? `${screen} ${stateOf(control)}` : stateOf(control);
    const at = opener === "" ? state : `${opener} > ${state}`;
    const isNew = !claimed.has(state) && !claimed.has(at);

    claimed.add(at);

    return isNew;
  });

const titleOf = (chain: ReadonlyArray<Pressable>) => chain.map(({ kind }) => kind).join(" then ");

const add = ({ found, screen }: Pressing, rule: string, what: string) => {
  found.push(findingAt(screen, rule, what));
};

const exactly = ({ body, method, path }: Write) => `${method} ${path} ${body}`;

function faultsOf(
  pressing: Pressing,
  chain: ReadonlyArray<Pressable>,
  { blocked, isDead, writes }: Pressed,
) {
  const name = titleOf(chain);
  const control = chain.at(-1);
  const [first] = asked(writes);
  const sent = asked(writes).map((write) => exactly(write));
  const again = asked(writes).find(
    (write) =>
      !SETS_A_VALUE.has(write.method) &&
      sent.indexOf(exactly(write)) !== sent.lastIndexOf(exactly(write)),
  );

  if (isDead && control?.chosen !== true) {
    add(pressing, "dead-press", `pressing ${name} does nothing and no reason stands by it`);
  }

  if (blocked) {
    pressing.tally.blocked += 1;

    if (first !== undefined) {
      add(pressing, "blocked-sends", `${name} is shown as blocked and sends ${callOf(first)}`);
    }
  }

  if (again !== undefined) {
    add(pressing, "sent-twice", `two presses of ${name} in one frame send ${callOf(again)} twice`);
  }
}

function refusalFaults(
  pressing: Pressing,
  chain: ReadonlyArray<Pressable>,
  { blocked, lost, said, writes }: Pressed,
  as: string,
) {
  const [first] = refused(writes);
  const control = chain.at(-1);

  if (first === undefined || blocked) return;

  if (said.length === 0 && callOf(first) === KEPT_AND_SENT_AGAIN) {
    pressing.tally.keptForLater += 1;
  } else if (said.length === 0) {
    add(
      pressing,
      "silent-refusal",
      `${titleOf(chain)} sends ${callOf(first)}, and the screen says nothing when it is refused ${as}`,
    );
  }

  for (const field of control?.submits === true ? lost : []) {
    add(
      pressing,
      "typing-lost",
      `the refused press of ${titleOf(chain)} changes what was typed into ${field}`,
    );
  }
}

async function againFailing(pressing: Pressing, chain: ReadonlyArray<Step>, once: Pressed) {
  const held = refused(once.writes).find((write) => isHeldForRestore(pressing.crew, write));

  refusalFaults(pressing, chain, once, held === undefined ? "as a failure" : "for a Restore");

  if (held === undefined) return;

  const failed = await pressAs(pressing, chain, 1, "failure");

  if (failed === null || !failed.writes.some((write) => callOf(write) === callOf(held))) {
    add(pressing, "unreached", `the walk cannot send ${callOf(held)} again from ${titleOf(chain)}`);

    return;
  }

  pressing.tally.refusedForRestore += 1;
  refusalFaults(pressing, chain, failed, "as a failure");

  const distinct = ({ said }: Pressed) => [...new Set(said)].toSorted().join("\n");

  if (distinct(once) === distinct(failed)) {
    add(
      pressing,
      "restore-unsaid",
      `${titleOf(chain)} sends ${callOf(held)}, and the screen says the same for a Restore as for a failure`,
    );
  }
}

async function tryOut(
  pressing: Pressing,
  prefix: ReadonlyArray<Step>,
  control: Pressable,
): Promise<void> {
  const times = control.opens ? 1 : 2;
  const chain = [...prefix, { ...control, times }] as const;
  const pressed = await pressAs(pressing, chain, times, "restore");

  if (pressed === null) {
    add(
      pressing,
      "unreached",
      `the walk cannot press ${titleOf(chain)} on a freshly opened screen`,
    );

    return;
  }

  const isUndone = pressed.isDead && times === 2;
  const once = isUndone ? ((await pressAs(pressing, chain, 1, "restore")) ?? pressed) : pressed;
  const taken = [...prefix, { ...control, times: isUndone ? 1 : times }] as const;

  faultsOf(pressing, chain, once);
  pressing.tally.writes += asked(once.writes).length;
  pressing.tally.unasked += once.writes.length - asked(once.writes).length;

  if (once.writes.some(({ path }) => path.startsWith(SIGNS_OUT))) {
    pressing.signOuts.push({
      screen: pressing.screen,
      chain: chain.map(({ key }) => key),
      title: titleOf(chain),
    });
  }

  if (asked(once.writes).length > 0) await againFailing(pressing, chain, once);

  if (chain.length >= DEEPEST) return;

  const opener = chain.map(({ group }) => group).join(" then ");

  await sequence(claim(pressing.claimed, once.revealed, { opener }), (next) =>
    tryOut(pressing, taken, next),
  );
}

async function typeEverywhere(
  stage: Stage,
  passages: Set<string>,
  held: Map<string, Entry>,
): Promise<void> {
  const { page } = stage.visit;
  const shown = await page.evaluate((letters) => window.actCheck.passages(letters), PASSAGE);
  const fields = await page.evaluate(() => window.actCheck.typedFields());

  for (const passage of shown) passages.add(passage);

  await sequence([...fields.keys()], async (nth) => {
    await page.evaluate((field) => {
      window.actCheck.focusField(field);
    }, nth);
    await page.keyboard.insertText(TYPED_BY_OWNER);
    await page.keyboard.press("Enter");
    await rest(stage);
  });

  for (const entry of await page.evaluate(() => window.actCheck.entries())) {
    held.set(`${String(entry[0])} ${entry[1]}`, entry);
  }
}

export interface Share {
  readonly at: number;
  readonly of: number;
}

const WHOLE: Share = { at: 0, of: 1 };

function sharedOut<Job extends { readonly screen: WalkScreen }>(
  jobs: ReadonlyArray<Job>,
  first: WalkScreen | undefined,
  { at, of }: Share,
): ReadonlyArray<Job> {
  const loads = Array.from({ length: of }, () => 0);

  return jobs.filter(({ screen }) => {
    const taker = screen === first ? 0 : loads.indexOf(Math.min(...loads));

    loads[taker] = (loads[taker] ?? 0) + 1;

    return taker === at;
  });
}

export async function pressFaults(
  crew: Crew,
  screens: ReadonlyArray<WalkScreen>,
  share: Share = WHOLE,
): Promise<{
  findings: ReadonlyArray<Finding>;
  signOuts: ReadonlyArray<SignOut>;
  kept: Kept;
}> {
  const claimed = new Set<string>();
  const signOuts: Array<SignOut> = [];
  const tally: Tally = {
    presses: 0,
    writes: 0,
    blocked: 0,
    refusedForRestore: 0,
    typed: 0,
    unasked: 0,
    keptForLater: 0,
  };
  const surveyed: Array<ReadonlyArray<Pressable>> = [];
  const passages = new Set<string>();
  const held = new Map<string, Entry>();
  const onEveryScreen = (work: (stage: Stage, index: number) => Promise<void>) =>
    Promise.all(
      screens.map((screen, index) =>
        onScreen(crew, screen, async (stage) => {
          await open(stage);
          await work(stage, index);

          return [];
        }),
      ),
    );
  const missed = await onEveryScreen(async (stage, index) => {
    surveyed[index] = await stage.visit.page.evaluate(() => window.actCheck.pressables());
    if (share.at === 0) await typeEverywhere(stage, passages, held);
  });
  const jobs = screens.flatMap((screen, index) =>
    claim(claimed, surveyed[index] ?? [], { screen: screen.name }).map((control) => ({
      screen,
      control,
    })),
  );
  const pressJob = ({ control, screen }: (typeof jobs)[number], isUrgent = false) => {
    const run = async (stage: Stage) => {
      const pressing: Pressing = {
        crew,
        screen,
        stage,
        found: [],
        claimed,
        tally,
        signOuts,
        isDirty: false,
      };

      await stage.visit.page.clock.install();
      await open(stage);
      await tryOut(pressing, [], control);

      return pressing.found;
    };

    return onScreen(crew, screen, run, isUrgent);
  };
  const inOrder = new Map<string, Promise<ReadonlyArray<Finding>>>();
  const found = await Promise.all(
    sharedOut(jobs, screens[0], share).map((job) => {
      const { kind, perScreen } = job.control;

      if (!perScreen) return pressJob(job);

      const next = Promise.resolve(inOrder.get(kind)).then(() => pressJob(job, true));

      inOrder.set(kind, next);

      return next;
    }),
  );
  if (share.at > 0 && signOuts.length > 0) {
    await onEveryScreen((stage) => typeEverywhere(stage, passages, held));
  }

  const empty = [
    subjects("dead-press", tally.presses, "control to press"),
    subjects("sent-twice", tally.writes, "control that writes"),
    subjects("blocked-sends", tally.blocked, "control shown as blocked"),
    subjects("restore-unsaid", tally.refusedForRestore, "write that a Restore refuses"),
    subjects("typing-lost", tally.typed, "field beside a control that writes"),
    subjects("silent-refusal", tally.writes, "write to refuse"),
    subjects("silent-refusal-exception", tally.keptForLater, "Look save that is refused silently"),
  ];

  process.stdout.write(`Pressed: ${JSON.stringify(tally)}.\n`);

  return {
    findings: [...missed.flat(), ...found.flat(), ...empty.flat()],
    signOuts,
    kept: { entries: [...held.values()], passages: [...passages] },
  };
}
