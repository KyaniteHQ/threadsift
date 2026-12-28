import { sequence } from "../sample-instance/sequence.ts";
import { isHeldForRestore, findingAt, onScreen, open, rest, subjects } from "./act-stage.ts";
import type { Crew, Stage, Write } from "./act-stage.ts";
import type { Pressable } from "./page/act.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const SAVES_UNASKED = /^\/api\/items\/\d+\/reading-progress$/u;
const SIGNS_OUT = "/api/logout";
const SETS_A_VALUE = new Set(["PATCH"]);

export interface SignOut {
  readonly screen: WalkScreen;
  readonly chain: ReadonlyArray<string>;
}

interface Tally {
  presses: number;
  writes: number;
  blocked: number;
  refusedForRestore: number;
  typed: number;
  unasked: number;
}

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

async function press(pressing: Pressing, key: string, times: 1 | 2): Promise<boolean> {
  const { stage } = pressing;
  const isThere = await stage.visit.page.evaluate(
    ([wanted, count]) => window.actCheck.press(wanted, count),
    [key, times] as const,
  );

  if (isThere) await rest(stage);

  return isThere;
}

async function bringTo(pressing: Pressing, chain: ReadonlyArray<Pressable>): Promise<boolean> {
  const { stage } = pressing;

  if (pressing.isDirty) await open(stage);
  pressing.isDirty = false;

  let isThere = true;

  await sequence(chain.slice(0, -1), async ({ key }) => {
    pressing.isDirty = true;
    isThere &&= await press(pressing, key, 1);
  });

  return isThere;
}

const lines = ({ stage }: Pressing) =>
  stage.visit.page.evaluate(() => window.actCheck.shownLines());

interface Pressed {
  readonly writes: ReadonlyArray<Write>;
  readonly said: ReadonlyArray<string>;
  readonly lost: ReadonlyArray<string>;
  readonly isDead: boolean;
}

async function pressAs(
  pressing: Pressing,
  chain: ReadonlyArray<Pressable>,
  times: 1 | 2,
  refusal: Stage["refusal"],
): Promise<Pressed | null> {
  const { stage } = pressing;
  const control = chain.at(-1);

  if (control === undefined || !(await bringTo(pressing, chain))) return null;

  const typed = await stage.visit.page.evaluate(
    (key) => window.actCheck.fillBeside(key),
    control.key,
  );

  if (typed > 0) await rest(stage);

  const before = await lines(pressing);

  stage.refusal = refusal;
  stage.writes.length = 0;
  stage.reads.length = 0;

  if (!(await press(pressing, control.key, times))) return null;

  const writes = [...stage.writes];
  const hadEffect = await stage.visit.page.evaluate(() => window.actCheck.hadEffect());
  const lost =
    writes.length > 0 ? await stage.visit.page.evaluate(() => window.actCheck.lostTyping()) : [];
  const after = await lines(pressing);
  const isDead = writes.length === 0 && stage.reads.length === 0 && !hadEffect;

  pressing.tally.presses += 1;
  pressing.tally.typed += writes.length > 0 ? typed : 0;
  pressing.isDirty = pressing.isDirty || !isDead;

  return { writes, lost, isDead, said: after.filter((line) => !before.includes(line)) };
}

const claim = (claimed: Set<string>, controls: ReadonlyArray<Pressable>) =>
  controls.filter(({ blocked, kind }) => {
    const state = blocked ? `${kind} blocked` : kind;
    const isNew = !claimed.has(state);

    claimed.add(state);

    return isNew;
  });

const titleOf = (chain: ReadonlyArray<Pressable>) => chain.map(({ kind }) => kind).join(" then ");

const add = ({ found, screen }: Pressing, rule: string, what: string) => {
  found.push(findingAt(screen, rule, what));
};

const asked = (writes: ReadonlyArray<Write>) =>
  writes.filter(({ path }) => !SAVES_UNASKED.test(path));

const callOf = ({ method, path }: Write) => `${method} ${path.replaceAll(/\d+/gu, "0")}`;

function faultsOf(
  pressing: Pressing,
  chain: ReadonlyArray<Pressable>,
  { isDead, lost, writes }: Pressed,
) {
  const name = titleOf(chain);
  const control = chain.at(-1);
  const [first] = asked(writes);
  const sent = asked(writes).map((write) => callOf(write) + write.body);
  const again = asked(writes).find(
    (write) =>
      !SETS_A_VALUE.has(write.method) &&
      sent.indexOf(callOf(write) + write.body) !== sent.lastIndexOf(callOf(write) + write.body),
  );

  if (isDead) {
    add(pressing, "dead-press", `pressing ${name} does nothing and no reason stands by it`);
  }

  if (control?.blocked === true) {
    pressing.tally.blocked += 1;

    if (first !== undefined) {
      add(pressing, "blocked-sends", `${name} is shown as blocked and sends ${callOf(first)}`);
    }
  }

  if (again !== undefined) {
    add(pressing, "sent-twice", `two presses of ${name} in one frame send ${callOf(again)} twice`);
  }

  for (const field of control?.submits === true ? lost : []) {
    add(
      pressing,
      "typing-lost",
      `the refused press of ${name} changes what was typed into ${field}`,
    );
  }
}

async function againFailing(pressing: Pressing, chain: ReadonlyArray<Pressable>, once: Pressed) {
  const held = asked(once.writes).find((write) => isHeldForRestore(pressing.crew, write));

  if (held === undefined) return;

  const failed = await pressAs(pressing, chain, 1, "failure");

  if (failed === null) return;

  pressing.tally.refusedForRestore += 1;

  if (once.said.join("\n") === failed.said.join("\n")) {
    add(
      pressing,
      "restore-unsaid",
      `${titleOf(chain)} sends ${callOf(held)}, and the screen says the same for a Restore as for a failure`,
    );
  }
}

async function tryOut(pressing: Pressing, chain: ReadonlyArray<Pressable>): Promise<void> {
  const known =
    chain.length === 1 ? new Set((await pressables(pressing)).map(({ kind }) => kind)) : null;
  const times = chain.at(-1)?.opens === true ? 1 : 2;
  const pressed = await pressAs(pressing, chain, times, "restore");

  if (pressed === null) return;

  const isUndone = pressed.isDead && times === 2;
  const once = isUndone ? ((await pressAs(pressing, chain, 1, "restore")) ?? pressed) : pressed;

  faultsOf(pressing, chain, once);
  pressing.tally.writes += asked(once.writes).length;
  pressing.tally.unasked += once.writes.length - asked(once.writes).length;

  if (once.writes.some(({ path }) => path.startsWith(SIGNS_OUT))) {
    pressing.signOuts.push({ screen: pressing.screen, chain: chain.map(({ key }) => key) });
  }

  if (asked(once.writes).length > 0) {
    await againFailing(pressing, chain, once);

    return;
  }

  if (known === null || once.isDead) return;

  const now = await pressables(pressing);
  const revealed = claim(
    pressing.claimed,
    now.filter(({ kind }) => !known.has(kind)),
  );

  await sequence(revealed, (next) => tryOut(pressing, [...chain, next]));
}

export async function pressFaults(
  crew: Crew,
  screens: ReadonlyArray<WalkScreen>,
): Promise<{ findings: ReadonlyArray<Finding>; signOuts: ReadonlyArray<SignOut> }> {
  const claimed = new Set<string>();
  const signOuts: Array<SignOut> = [];
  const tally: Tally = {
    presses: 0,
    writes: 0,
    blocked: 0,
    refusedForRestore: 0,
    typed: 0,
    unasked: 0,
  };
  const turns = screens.map(() => Promise.withResolvers<boolean>());
  const found = await Promise.all(
    screens.map((screen, index) =>
      onScreen(crew, screen, async (stage) => {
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

        try {
          await open(stage);

          const all = await pressables(pressing);

          await turns[index - 1]?.promise;

          const own = claim(claimed, all);

          turns[index]?.resolve(true);
          await sequence(own, (control) => tryOut(pressing, [control]));
        } finally {
          turns[index]?.resolve(true);
        }

        return pressing.found;
      }),
    ),
  );
  const empty = [
    subjects("dead-press", tally.presses, "control to press"),
    subjects("sent-twice", tally.writes, "control that writes"),
    subjects("blocked-sends", tally.blocked, "control shown as blocked"),
    subjects("restore-unsaid", tally.refusedForRestore, "write that a Restore refuses"),
    subjects("typing-lost", tally.typed, "field beside a control that writes"),
  ];

  process.stdout.write(`Pressed: ${JSON.stringify(tally)}.\n`);

  return { findings: [...found.flat(), ...empty.flat()], signOuts };
}
