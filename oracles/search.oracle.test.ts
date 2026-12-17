/* oxlint-disable threadsift/no-comments, eslint/max-lines, typescript/prefer-readonly-parameter-types -- An oracle states each law as prose above its code, in one file that holds its model, driver and check, and its parameters are the test Instance and the framework's Observation. */
/*
This oracle owns what a search of the library returns: the Items that
GET /api/items?q= answers, checked after Pastes and after later changes. Its
exact-answer, case and one-character laws own searchTerms and searchText (the
fold of search-terms.ts) and matching, fetchedPartWrites, digestPartWrites
and notePartWrites (search.ts) with the functions they call. Its status law
owns searchTerms and matching.

    GET /api/items?q=quok          // → every Item with a word starting "quok" in a covered part, and no other Item
    GET /api/items?q=backup sqlite // → only Items that hold both words, in any covered parts
    GET /api/items?q=QUOKKA        // → the same Items as q=quokka
    GET /api/items?q=q             // → only Items with the whole word "q"
    GET /api/items?q=<200 code points> // → 200, and 400 from 201 code points on

A title reads "cooperate" on screen and holds a soft hyphen after "co". Does
q=cooperate find it? The reader typed the word they saw, so it must. The same
question has the same answer for "KIZ" typed for "kız", and for a Georgian
headline in capitals typed exactly as it is stored.

Three parts make the answer. A word is a run of letters and digits with the
marks attached to them, by the Unicode tables of the runtime, read after
every invisible character (Default_Ignorable_Code_Point) is dropped. The
fold makes two words the same when they differ only in case, and reads i, I,
ı and İ as one letter, also when a dot above (U+0307) follows I, i or ı: lower-casing and decomposing
İ write the dot after i or I, and upper-casing ı with the dot writes I with
the dot. The covered parts are the page title, the post text,
the Digest's title, the Summary, the Tags and the Note of an Item as they
stand at the moment of the search.

Exact answer: for every library reached by Pastes, refreshes, Notes and
deletes, and for every query that holds a word, search returns exactly the
Items in which every typed word, folded, starts a folded word of a covered
part (route-input.ts, the q parameter: "Matches Items that hold every word it
contains, as the start of a word (a word of one letter matches only a whole
word)"). A caller sees a break as a missing Item,
or as an Item that does not hold the word.

Case: for every query, typing it in capitals or in small letters returns the
same Items. One-character words: a typed word of one code point matches only
an Item that holds that whole word (database-and-search.md, Search). No
error: every q of at most 200 code points answers 200 and a longer one 400.

The model splits each covered part and each query into words with one
regular expression and compares folded words; it never reads production. The
driver runs a real Instance on its own SQLite database, sends every page and
Digest itself, so nothing is fetched and no Provider is called, and records
the slots of the Items each search returns, once after the Pastes and once
after the changes.

Limits: the histories hold no accented letter, no ß, no ligature, no Chinese
or Japanese text and no query without a word, because which spellings are one
word, and what a query without a word returns, are not decided. Kept
comments, Highlights and a GitHub repository's text are covered parts that
the histories do not write. The case law's histories also hold each i letter
with a dot above, and none of the nine small Cyrillic letters U+1C80 to U+1C88,
whose capitals fold to other letters, nor U+0149 (ŉ), which uppercases to ʼN.
*/
import { AssertionError } from "node:assert";

import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { array, constantFrom, nat, record, string } from "fast-check";
import type { Arbitrary } from "fast-check";
import { z } from "zod";

import { Instance } from "../test/instance.ts";
import { inOrder, until } from "../test/library-fixtures.ts";
import {
  LIMIT,
  caseVariants,
  codePointsIn,
  excludedFromCaseLaw,
  owedStatus,
} from "./search-laws.ts";

const DECISION = "Decision by Omer Faruk Oruc (GitHub OmerFarukOruc), 2026-12-15";
const NARROWING = "Decision by Omer Faruk Oruc (GitHub OmerFarukOruc), 2026-12-17";

const SOFT_HYPHEN = "­";
const ZERO_WIDTH_SPACE = "​";
const THAI_MARK = "ั";
const MTAVRULI_AN = "Ა";
const MKHEDRULI_AN = "ა";

const ALPHABET = [
  "a",
  "b",
  "A",
  "B",
  "i",
  "I",
  "ı",
  "İ",
  "1",
  SOFT_HYPHEN,
  ZERO_WIDTH_SPACE,
  MKHEDRULI_AN,
  MTAVRULI_AN,
  "ส",
  "ว",
  THAI_MARK,
] as const;

type Chars = ReadonlyArray<string>;
type Words = ReadonlyArray<Chars>;

interface RawItem {
  readonly title: Words;
  readonly text: Words;
  readonly digestTitle: Words;
  readonly summary: Words;
  readonly tags: Words;
  readonly note: Words;
}

interface RawChange {
  readonly kind: "note" | "refresh" | "delete";
  readonly item: number;
  readonly words: Words;
}

interface History {
  readonly items: ReadonlyArray<RawItem>;
  readonly changes: ReadonlyArray<RawChange>;
  readonly queries: ReadonlyArray<Words>;
}

interface Version {
  readonly title: string;
  readonly text: string;
  readonly digestTitle: string;
  readonly summary: string;
  readonly tags: ReadonlyArray<string>;
}

type Step =
  | {
      readonly kind: "paste";
      readonly slot: number;
      readonly version: Version;
      readonly mark: number;
    }
  | { readonly kind: "note"; readonly slot: number; readonly body: string }
  | { readonly kind: "delete"; readonly slot: number };

interface Plan {
  readonly saved: ReadonlyArray<Step>;
  readonly changed: ReadonlyArray<Step>;
  readonly queries: ReadonlyArray<string>;
}

/*
The grammar. A word is an array of characters from a small alphabet, so two
Items often share a start of a word and a query often matches some Items and
not others. The alphabet holds one member of each class a law names: plain
letters in both cases, the four i letters, a digit, two invisible characters,
a Georgian letter in both cases, and two Thai letters with a vowel mark.
*/
const DOT_ABOVE = "\u0307";
const DOTTED_I = ["i", "I", "ı", "İ"].map((letter) => `${letter}${DOT_ABOVE}`);

const historyOver = (letters: ReadonlyArray<string>): Arbitrary<History> => {
  const word = array(constantFrom(...letters.filter((letter) => !excludedFromCaseLaw(letter))), {
    minLength: 1,
    maxLength: 4,
  });
  const words = (max: number) => array(word, { minLength: 0, maxLength: max });

  return record({
    items: array(
      record({
        title: words(2),
        text: words(2),
        digestTitle: words(1),
        summary: words(1),
        tags: words(2),
        note: words(1),
      }),
      { minLength: 1, maxLength: 3 },
    ),
    changes: array(
      record({
        kind: constantFrom("note" as const, "refresh" as const, "delete" as const),
        item: nat({ max: 2 }),
        words: words(4),
      }),
      { minLength: 0, maxLength: 3 },
    ),
    queries: array(array(word, { minLength: 1, maxLength: 2 }), { minLength: 1, maxLength: 5 }),
  });
};

const history = historyOver(ALPHABET);
const dottedHistory = historyOver([...ALPHABET, ...DOTTED_I]);

/*
A generated word may begin with a mark or an invisible character, which no
word of a real text does, so resolve puts a letter before it. A change that
names a deleted Item is dropped, because no caller can change an Item that is
gone.
*/
const STARTS_WORD = /^[\p{L}\p{N}]/u;

const spell = (chars: Chars): string => {
  const spelled = chars.join("");

  return STARTS_WORD.test(spelled) ? spelled : `a${spelled}`;
};

const line = (part: Words): string => part.map((chars) => spell(chars)).join(" ");

const versionOf = (item: Readonly<RawItem>): Version => ({
  title: line(item.title),
  text: line(item.text),
  digestTitle: line(item.digestTitle),
  summary: line(item.summary),
  tags: item.tags.map((chars) => spell(chars)),
});

const refreshed = (part: Words): Version => ({
  title: line(part.slice(0, 1)),
  text: line(part.slice(1, 2)),
  digestTitle: line(part.slice(2, 3)),
  summary: line(part.slice(3, 4)),
  tags: [],
});

function resolve(raw: Readonly<History>): Plan {
  const saved: Array<Step> = [];

  raw.items.forEach((item, slot) => {
    saved.push({ kind: "paste", slot, version: versionOf(item), mark: slot });

    if (item.note.length > 0) saved.push({ kind: "note", slot, body: line(item.note) });
  });

  const gone = new Set<number>();
  const changed: Array<Step> = [];

  raw.changes.forEach((change, at) => {
    const slot = change.item % raw.items.length;

    if (gone.has(slot)) return;

    if (change.kind === "delete") {
      gone.add(slot);
      changed.push({ kind: "delete", slot });
    } else if (change.kind === "note") {
      changed.push({ kind: "note", slot, body: line(change.words) });
    } else {
      changed.push({
        kind: "paste",
        slot,
        version: refreshed(change.words),
        mark: raw.items.length + at,
      });
    }
  });

  return { saved, changed, queries: raw.queries.map((query) => line(query)) };
}

/*
The model. It reads the plan only. The words of a text are what one regular
expression finds after the invisible characters are dropped, and the fold is
a lower case with the four i letters read as one. A match compares what the
tokenizer keeps, which is the folded word without a dot above, while a typed
word of one code point is decided before the tokenizer, on the folded word.
*/
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
const ONE_I = new Set(["i", "I", "ı", "İ"]);
const PLAIN_I = new Set(["i", "I", "ı"]);

function fold(text: string): string {
  const letters: Array<string> = [];
  let dotFollowsI = false;

  for (const letter of text) {
    if (letter === DOT_ABOVE && dotFollowsI) {
      dotFollowsI = false;
    } else {
      dotFollowsI = PLAIN_I.has(letter);
      letters.push(ONE_I.has(letter) ? "i" : letter.toLowerCase());
    }
  }

  return letters.join("");
}

const wordsOf = (text: string): ReadonlyArray<string> =>
  (text.replaceAll(INVISIBLE, "").match(WORD) ?? []).map((found) => fold(found));

interface Shelf {
  readonly version: Version;
  readonly note: string;
}

function library(steps: ReadonlyArray<Step>): ReadonlyMap<number, Shelf> {
  const shelves = new Map<number, Shelf>();

  for (const step of steps) {
    const held = shelves.get(step.slot);

    if (step.kind === "paste") {
      shelves.set(step.slot, { version: step.version, note: held?.note ?? "" });
    } else if (step.kind === "delete") shelves.delete(step.slot);
    else if (held !== undefined) shelves.set(step.slot, { ...held, note: step.body });
  }

  return shelves;
}

const covered = ({ version, note }: Readonly<Shelf>): ReadonlyArray<string> =>
  [
    version.title,
    version.text,
    version.digestTitle,
    version.summary,
    ...version.tags,
    note,
  ].flatMap((part) => wordsOf(part));

const tokenOf = (word: string): string => word.replaceAll(DOT_ABOVE, "");

const holds = (stored: ReadonlyArray<string>, typed: string): boolean =>
  Array.from(typed).length === 1
    ? stored.some((storedWord) => tokenOf(storedWord) === tokenOf(typed))
    : stored.some((storedWord) => tokenOf(storedWord).startsWith(tokenOf(typed)));

function answer(shelves: ReadonlyMap<number, Shelf>, query: string): ReadonlyArray<number> {
  const typed = wordsOf(query);

  return [...shelves]
    .flatMap(([slot, shelf]) =>
      typed.every((typedWord) => holds(covered(shelf), typedWord)) ? [slot] : [],
    )
    .toSorted((one, other) => one - other);
}

interface Expected {
  readonly saved: ReadonlyArray<ReadonlyArray<number>>;
  readonly changed: ReadonlyArray<ReadonlyArray<number>>;
}

const expectedOf = (plan: Readonly<Plan>, queries: ReadonlyArray<string>): Expected => ({
  saved: queries.map((query) => answer(library(plan.saved), query)),
  changed: queries.map((query) => answer(library([...plan.saved, ...plan.changed]), query)),
});

/*
The driver. One history is one Instance with its own database. Each Paste
sends its page and its Digest, and the driver waits until the Reader shows
that Digest before it goes on, because the index follows the Digest job. A
Paste that cannot settle (its job threw and waits to retry, its fetch or
Digest failed, or the settle deadline ran out) and a Note that is not saved
do not stop the history. The driver still records every search, so a missing
word is a violation that a law judges, and then throws the first failure, so
a history whose setup failed never passes. The filler gives
every page the 100 words an article needs, in letters the alphabet does not
hold, so no query matches it. The address, the Topic and the Key points are not
covered parts, and they hold letters of the alphabet, so a search that read
them would return an Item the model does not.
*/
const FILLER = Array.from({ length: 110 }, (_, at) => (at % 2 === 0 ? "zqz" : "qzq")).join(" ");

const SavedSchema = z.object({ item: z.object({ id: z.number() }) });
const ListSchema = z.object({ items: z.array(z.object({ id: z.number() })) });

const markOf = (mark: number): string => `zv${"q".repeat(mark + 1)}`;

const summaryOf = (version: Readonly<Version>, mark: number): string =>
  `${version.summary} ${markOf(mark)}`.trim();

type Detail = Awaited<ReturnType<Instance["detail"]>>;

const SlotsSchema = z.array(z.number());
const CasedSchema = z.object({ typed: SlotsSchema, capitals: SlotsSchema, small: SlotsSchema });

type Cased = { readonly [Part in keyof z.infer<typeof CasedSchema>]: ReadonlyArray<number> };
type Answer = ReadonlyArray<number> | number | Cased;
type Observe = (checkpoint: string, value: Answer) => void;
type Ask = (
  instance: Instance,
  slots: ReadonlyMap<number, number>,
  query: string,
) => Promise<Answer>;

const JOB_WAITS_FOR_RETRY =
  "select count(*) as n from jobs where item_id = ? and kind in ('fetch', 'digest') and state = 'queued' and attempts > 0";

function pasteFailure(instance: Instance, item: Readonly<Detail>): string | undefined {
  const named = `Item ${String(item.id)}`;

  if (instance.database.count(JOB_WAITS_FOR_RETRY, item.id) > 0) {
    return `the fetch or Digest job of ${named} threw and waits for its retry`;
  }

  if (item.status === "failed") return `${named} failed to save: ${item.reason}`;

  return item.digestOutcome === "failed"
    ? `the Digest of ${named} failed: ${item.digestFailure}`
    : undefined;
}

async function whyUnsettled(
  instance: Instance,
  id: number,
  summary: string,
): Promise<string | undefined> {
  try {
    const settled = await until(
      `Item ${String(id)} shows its Digest`,
      async () => {
        const item = await instance.detail(id);

        return {
          failure: pasteFailure(instance, item),
          shown: item.status === "ready" && item.digest?.summary === summary,
        };
      },
      ({ failure, shown }) => failure !== undefined || shown,
    );

    return settled.failure;
  } catch (cause) {
    if (cause instanceof AssertionError) return cause.message;

    throw cause;
  }
}

type Paste = Extract<Step, { readonly kind: "paste" }>;

async function pasted(
  instance: Instance,
  ids: Map<number, number>,
  step: Readonly<Paste>,
): Promise<string | undefined> {
  const summary = summaryOf(step.version, step.mark);
  const { item } = await instance.read("POST", "/api/items", SavedSchema, {
    url: `https://example.com/a/${String(step.slot)}`,
    page: { markdown: `${FILLER}\n\n${step.version.text}`, title: `zqz ${step.version.title}` },
    digest: {
      title: `zqz ${step.version.digestTitle}`,
      topic: "a b i",
      tags: [...step.version.tags],
      summary,
      keyPoints: ["a b i 1"],
    },
  });

  ids.set(step.slot, item.id);

  return whyUnsettled(instance, item.id, summary);
}

async function applied(
  instance: Instance,
  ids: Map<number, number>,
  step: Readonly<Step>,
): Promise<string | undefined> {
  if (step.kind === "paste") return pasted(instance, ids, step);

  const id = ids.get(step.slot);

  if (id === undefined) throw new Error(`slot ${String(step.slot)} holds no Item`);

  if (step.kind === "delete") {
    const gone = await instance.send("DELETE", `/api/items/${String(id)}`);

    if (gone.status !== 204) throw new Error(`delete answered ${String(gone.status)}`);

    ids.delete(step.slot);

    return undefined;
  }

  const { note } = await instance.detail(id);

  const saved = await instance.send("PUT", `/api/items/${String(id)}/note`, {
    body: step.body,
    revision: note.revision,
  });

  return saved.status < 200 || saved.status > 299
    ? `the Note of Item ${String(id)} answered ${String(saved.status)}`
    : undefined;
}

async function searched(
  instance: Instance,
  slots: ReadonlyMap<number, number>,
  query: string,
): Promise<ReadonlyArray<number>> {
  const found = await instance.read("GET", `/api/items?q=${encodeURIComponent(query)}`, ListSchema);
  const slotOf = new Map([...slots].map(([slot, id]) => [id, slot]));

  return found.items.map(({ id }) => slotOf.get(id) ?? -1).toSorted((one, other) => one - other);
}

async function driven(
  plan: Readonly<Plan>,
  queries: ReadonlyArray<string>,
  observe: Observe,
  ask: Ask,
): Promise<void> {
  const instance = await Instance.start();

  try {
    await instance.setUp();

    const ids = new Map<number, number>();

    const failures: Array<string> = [];
    const apply = (steps: ReadonlyArray<Step>) =>
      inOrder(steps, async (step) => {
        const failure = await applied(instance, ids, step);

        if (failure !== undefined) failures.push(failure);
      });
    const search = (checkpoint: string) =>
      inOrder(queries, async (query) => {
        observe(checkpoint, await ask(instance, ids, query));
      });

    await apply(plan.saved);
    await search("saved");
    await apply(plan.changed);
    await search("changed");

    const [first] = failures;

    if (first !== undefined) throw new Error(first);
  } finally {
    await instance.close();
  }
}

const at = <Schema extends z.ZodType>(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  schema: Schema,
): ReadonlyArray<z.infer<Schema>> =>
  trace.flatMap((seen) => (seen.checkpoint === checkpoint ? [schema.parse(seen.value)] : []));

function compared(
  law: string,
  trace: ReadonlyArray<Observation>,
  expected: Readonly<Expected>,
): Verdict {
  for (const checkpoint of ["saved", "changed"] as const) {
    const seen = at(trace, checkpoint, SlotsSchema);
    const owed = expected[checkpoint];

    for (const [index, slots] of owed.entries()) {
      if (index < seen.length) {
        const verdict = differs(
          checkpoint,
          law,
          seen[index],
          slots,
          `query ${String(index)} returned other Items than it owes`,
        );

        if (verdict !== undefined) return verdict;
      }
    }

    if (seen.length !== owed.length) {
      return violation(
        checkpoint,
        `${String(seen.length)} of ${String(owed.length)} searches were recorded`,
        law,
      );
    }
  }

  return pass;
}

/*
The states a law needs. Each is read from the plan and the model's answer: a
query that some Item answers through a stored word of the named class.
*/
const rawWords = (shelf: Readonly<Shelf>): ReadonlyArray<string> =>
  [
    shelf.version.title,
    shelf.version.text,
    shelf.version.digestTitle,
    shelf.version.summary,
    ...shelf.version.tags,
    shelf.note,
  ].flatMap((part) => part.split(" ").filter((raw) => raw !== ""));

function answeredThrough(
  plan: Readonly<Plan>,
  queries: ReadonlyArray<string>,
  isClass: (raw: string) => boolean,
): boolean {
  const shelves = library(plan.saved);

  return queries.some((query) =>
    answer(shelves, query).some((slot) => {
      const shelf = shelves.get(slot);

      return (
        shelf !== undefined &&
        rawWords(shelf).some(
          (raw) => isClass(raw) && wordsOf(query).some((typed) => holds(wordsOf(raw), typed)),
        )
      );
    }),
  );
}

const INVISIBLE_INSIDE = /[\p{L}\p{N}\p{M}]\p{Default_Ignorable_Code_Point}+[\p{L}\p{N}\p{M}]/u;

function reachedOf(
  plan: Readonly<Plan>,
  queries: ReadonlyArray<string>,
  expected: Readonly<Expected>,
): Array<string> {
  const states: Array<string> = [];

  if (expected.saved.some((slots) => slots.length > 0)) states.push("a word found");
  if (expected.saved.some((slots) => slots.length === 0)) states.push("no Item found");
  if (expected.saved.some((slots, index) => slots.join() !== expected.changed[index]?.join())) {
    states.push("an answer changed");
  }
  if (answeredThrough(plan, queries, (raw) => INVISIBLE_INSIDE.test(raw))) {
    states.push("invisible inside a word");
  }
  if (answeredThrough(plan, queries, (raw) => raw.includes(MTAVRULI_AN))) {
    states.push("Mtavruli capital");
  }
  if (answeredThrough(plan, queries, (raw) => /[Iıİ]/u.test(raw))) states.push("i letters");
  if (answeredThrough(plan, queries, (raw) => raw.includes(THAI_MARK))) {
    states.push("mark inside a word");
  }

  return states;
}

const EXACT_STATES = [
  "a word found",
  "no Item found",
  "an answer changed",
  "invisible inside a word",
  "Mtavruli capital",
  "i letters",
  "mark inside a word",
] as const;

const NOTHING: RawItem = { title: [], text: [], digestTitle: [], summary: [], tags: [], note: [] };

const titled = (...title: ReadonlyArray<Chars>): RawItem => ({ ...NOTHING, title });

const CONSTRUCTED = [
  {
    name: "plain words in two Items",
    enters: ["a word found", "no Item found", "an answer changed"],
    build: (): History => ({
      items: [
        { ...NOTHING, title: [["a", "b"]], summary: [["b", "a"]] },
        { ...NOTHING, text: [["a", "b", "1"]], tags: [["b"]], note: [["1", "a"]] },
      ],
      changes: [
        { kind: "note", item: 1, words: [] },
        { kind: "delete", item: 0, words: [] },
      ],
      queries: [
        [["a"]],
        [["a", "b"]],
        [
          ["b", "a"],
          ["a", "b"],
        ],
        [["1", "a"]],
        [["b", "b"]],
      ],
    }),
  },
  {
    name: "a soft hyphen inside a title word",
    enters: ["invisible inside a word", "a word found"],
    build: (): History => ({
      items: [
        titled(["a", SOFT_HYPHEN, "b"]),
        { ...NOTHING, text: [["b", ZERO_WIDTH_SPACE, "a"]] },
      ],
      changes: [],
      queries: [[["a", "b"]], [["b", "a"]], [["b"]]],
    }),
  },
  {
    name: "a Georgian capital typed as stored",
    enters: ["Mtavruli capital", "a word found"],
    build: (): History => ({
      items: [titled([MTAVRULI_AN, MTAVRULI_AN]), titled(["a", "a"])],
      changes: [],
      queries: [[[MTAVRULI_AN, MTAVRULI_AN]], [[MKHEDRULI_AN, MKHEDRULI_AN]]],
    }),
  },
  {
    name: "dotless i in three cases",
    enters: ["i letters", "a word found"],
    build: (): History => ({
      items: [titled(["a", "ı", "b"]), titled(["I", "b"]), { ...NOTHING, note: [["İ", "a"]] }],
      changes: [],
      queries: [[["a", "I", "b"]], [["a", "i", "b"]], [["ı", "b"]], [["i", "a"]], [["I", "a"]]],
    }),
  },
  {
    name: "a Thai word typed to one letter past its mark",
    enters: ["mark inside a word", "a word found"],
    build: (): History => ({
      items: [titled(["ส", THAI_MARK, "ว", "ส"]), titled(["ส", "ว"])],
      changes: [],
      queries: [
        [["ส", THAI_MARK, "ว", "ส"]],
        [["ส", THAI_MARK, "ว"]],
        [["ส", THAI_MARK]],
        [["ส", "ว"]],
      ],
    }),
  },
  {
    name: "a dotted capital I typed in the cases of its decomposition",
    enters: ["i letters", "a word found", "no Item found"],
    build: (): History => ({
      items: [titled(["i", "a"]), titled(["İ"])],
      changes: [],
      queries: [[["İ"]], [["I", "a"]], [["b"]]],
    }),
  },
  {
    name: "a word that only a Tag holds",
    enters: ["a word found", "no Item found"],
    build: (): History => ({
      items: [{ ...NOTHING, tags: [["b", "a"]] }, titled(["a", "b"])],
      changes: [],
      queries: [[["b", "a"]], [["a", "b"]], [["a", "a"]]],
    }),
  },
] as const;

const CASE_ONLY = [
  {
    name: "a composed capital I followed by a second dot above",
    enters: ["i letters", "a word found"],
    build: (): History => ({
      items: [titled(["i"]), titled(["i", "a"]), titled(["İ"])],
      changes: [],
      queries: [[[`İ${DOT_ABOVE}`]]],
    }),
  },
  {
    name: "a stored capital I with a second dot above, queried with one dot",
    enters: ["i letters", "a word found"],
    build: (): History => ({
      items: [titled([`İ${DOT_ABOVE}`])],
      changes: [],
      queries: [[[`i${DOT_ABOVE}`]], [[`I${DOT_ABOVE}`]], [[`ı${DOT_ABOVE}`]]],
    }),
  },
  {
    name: "a dotless i followed by a dot above in the cases of its capital",
    enters: ["i letters", "a word found", "no Item found"],
    build: (): History => ({
      items: [titled(["i"]), titled(["i", "a"]), titled(["İ"])],
      changes: [],
      queries: [[[`ı${DOT_ABOVE}`]], [[`I${DOT_ABOVE}`]], [[`i${DOT_ABOVE}`, "a"]], [["b"]]],
    }),
  },
] as const;

const droppedSlot = (trace: ReadonlyArray<Observation>): ReadonlyArray<Observation> | undefined => {
  const index = trace.findIndex(({ value }) => Array.isArray(value) && value.length > 0);
  const seen = trace[index];

  return seen === undefined || !Array.isArray(seen.value)
    ? undefined
    : trace.with(index, { checkpoint: seen.checkpoint, value: seen.value.slice(1) });
};

const HISTORIES = { arbitrary: history, fixedSeeds: [20_261_215] } as const;

oracleProperty<History, Expected, Plan>({
  id: "search returns exactly the Items that hold every typed word",
  owns: [
    "src/core/contract/search-terms.ts#searchTerms",
    "src/core/contract/search-terms.ts#searchText",
    "src/features/item/core/search.ts#matching",
    "src/features/item/core/search.ts#fetchedPartWrites",
    "src/features/item/core/search.ts#digestPartWrites",
    "src/features/item/core/search.ts#notePartWrites",
  ],
  law: {
    statement:
      "For every library reached by Pastes, refreshes, Notes and deletes, and for every query that holds a word, search returns exactly the Items in which every typed word, folded, starts a folded word of a covered part.",
    authority: `src/http/route-input.ts, the q parameter: "Matches Items that hold every word it contains, as the start of a word, in the title, the Digest's title, post text, Kept comments, Summary, Tags, a GitHub repository's description and topics, Highlights or Note." ${DECISION}: a word is a run of letters and digits with their marks, read without invisible characters; i, I, ı and İ are one letter.`,
    limits:
      "No accented letter, ß, ligature, Chinese or Japanese text, and no query without a word. Kept comments, Highlights and repository text are not written.",
  },
  histories: { ...HISTORIES, runs: 10, states: [...EXACT_STATES], constructed: [...CONSTRUCTED] },
  resolve,
  model: (plan) => expectedOf(plan, plan.queries),
  reached: (plan, _trace, expected) => reachedOf(plan, plan.queries, expected),
  driver: (plan, observe) => driven(plan, plan.queries, observe, searched),
  check: (_plan, trace, expected) => compared("exact answer", trace, expected),
  calibrations: [
    {
      name: "an Item that holds the word is left out",
      law: "exact answer",
      history: { constructed: "plain words in two Items" },
      corrupt: droppedSlot,
    },
  ],
});

/*
The case law is a relation between three searches, so it needs no model of
the answer: the query as typed, in capitals and in small letters must return
the same Items. The runtime's own upper and lower case make the variants,
which is what a keyboard with Caps Lock sends.
*/
const cased: Ask = async (instance, slots, query) => {
  const variants = caseVariants(query);

  return {
    typed: await searched(instance, slots, variants.typed),
    capitals: await searched(instance, slots, variants.capitals),
    small: await searched(instance, slots, variants.small),
  };
};

const fewerCapitals = (all: Cased): Cased => ({ ...all, capitals: all.capitals.slice(1) });

function sameInEveryCase(trace: ReadonlyArray<Observation>, owed: number): Verdict {
  const searches = (["saved", "changed"] as const).flatMap((checkpoint) =>
    at(trace, checkpoint, CasedSchema).map((seen) => ({ checkpoint, seen })),
  );

  for (const { checkpoint, seen } of searches) {
    const verdict =
      differs(
        checkpoint,
        "case",
        seen.capitals,
        seen.typed,
        "the query in capitals returned other Items",
      ) ??
      differs(
        checkpoint,
        "case",
        seen.small,
        seen.typed,
        "the query in small letters returned other Items",
      );

    if (verdict !== undefined) return verdict;
  }

  return searches.length === owed
    ? pass
    : violation(
        "changed",
        `${String(searches.length)} of ${String(owed)} searches were recorded`,
        "case",
      );
}

oracleProperty<History, number, Plan>({
  id: "search returns the same Items in every case",
  owns: [
    "src/core/contract/search-terms.ts#searchTerms",
    "src/core/contract/search-terms.ts#searchText",
    "src/features/item/core/search.ts#matching",
    "src/features/item/core/search.ts#fetchedPartWrites",
    "src/features/item/core/search.ts#digestPartWrites",
    "src/features/item/core/search.ts#notePartWrites",
  ],
  law: {
    statement:
      "For every library and every query that holds a word, the query typed in capitals and the query typed in small letters return the same Items as the query as typed.",
    authority: `${DECISION}: search ignores case, and i, I, ı and İ are one letter.`,
    limits: `The variants are the runtime's toUpperCase and toLowerCase. No accented letter and no ß. ${NARROWING}: none of the nine small Cyrillic letters U+1C80 to U+1C88, whose capitals fold to other letters, nor U+0149 (ŉ), which uppercases to ʼN.`,
  },
  histories: {
    ...HISTORIES,
    arbitrary: dottedHistory,
    runs: 6,
    states: [...EXACT_STATES],
    constructed: [...CONSTRUCTED, ...CASE_ONLY],
  },
  resolve,
  model: (plan) => plan.queries.length * 2,
  reached: (plan, trace) =>
    reachedOf(plan, plan.queries, {
      saved: at(trace, "saved", CasedSchema).map(({ typed }) => typed),
      changed: at(trace, "changed", CasedSchema).map(({ typed }) => typed),
    }),
  driver: (plan, observe) => driven(plan, plan.queries, observe, cased),
  check: (_plan, trace, owed) => sameInEveryCase(trace, owed),
  calibrations: [
    {
      name: "capitals find one Item fewer",
      law: "case",
      history: { constructed: "plain words in two Items" },
      corrupt: (trace) => {
        const index = trace.findIndex(({ value }) => CasedSchema.parse(value).capitals.length > 0);
        const seen = trace[index];

        return seen === undefined
          ? undefined
          : trace.with(index, {
              checkpoint: seen.checkpoint,
              value: fewerCapitals(CasedSchema.parse(seen.value)),
            });
      },
    },
  ],
});

/*
A typed word of one code point is not a start of a word: it must be the whole
word. The queries of this law are the first letters of the generated query
words, so each holds only words of one code point.
*/
const firstLetters = (plan: Readonly<Plan>): ReadonlyArray<string> =>
  plan.queries.map((query) =>
    query
      .split(" ")
      .map((typed) => Array.from(typed)[0] ?? "a")
      .join(" "),
  );

oracleProperty<History, Expected, Plan>({
  id: "a typed word of one code point matches only that whole word",
  owns: [
    "src/core/contract/search-terms.ts#searchTerms",
    "src/core/contract/search-terms.ts#searchText",
    "src/features/item/core/search.ts#matching",
    "src/features/item/core/search.ts#fetchedPartWrites",
    "src/features/item/core/search.ts#digestPartWrites",
    "src/features/item/core/search.ts#notePartWrites",
  ],
  law: {
    statement:
      "For every library and every query whose words are one code point each, search returns exactly the Items that hold each typed word as a whole folded word of a covered part.",
    authority:
      'docs/architecture/database-and-search.md, Search: "A search term of one code point matches a whole token, because expanding a one-letter prefix can scan much of the index."',
    limits: "The same alphabet and covered parts as the exact answer law.",
  },
  histories: {
    ...HISTORIES,
    runs: 6,
    states: ["a word found", "no Item found"],
    measured: [
      "an answer changed",
      "invisible inside a word",
      "Mtavruli capital",
      "i letters",
      "mark inside a word",
    ],
    constructed: [
      {
        name: "one letter beside a longer word that starts with it",
        enters: ["a word found", "no Item found"],
        build: (): History => ({
          items: [titled(["a"], ["b", "a"]), titled(["a", "b"]), titled(["1", "1"])],
          changes: [],
          queries: [[["a"]], [["b"]], [["a"], ["b"]], [["1"]]],
        }),
      },
    ],
  },
  resolve,
  model: (plan) => expectedOf(plan, firstLetters(plan)),
  reached: (plan, _trace, expected) => reachedOf(plan, firstLetters(plan), expected),
  driver: (plan, observe) => driven(plan, firstLetters(plan), observe, searched),
  check: (_plan, trace, expected) => compared("one-character words", trace, expected),
  calibrations: [
    {
      name: "a whole-word match is left out",
      law: "one-character words",
      history: { constructed: "one letter beside a longer word that starts with it" },
      corrupt: droppedSlot,
    },
  ],
});

/*
No query text makes the list fail. The text is any string without a lone
surrogate, because a URL cannot carry one, up to ten code points past the limit.
*/
const statusOf: Ask = async (instance, _slots, query) =>
  (await instance.send("GET", `/api/items?q=${encodeURIComponent(query)}`)).status;

const SEEDED: Plan = resolve({ items: [titled(["a", "b"])], changes: [], queries: [[["a"]]] });

oracleProperty<ReadonlyArray<string>, ReadonlyArray<number>>({
  id: "search answers every query text",
  owns: [
    "src/core/contract/search-terms.ts#searchTerms",
    "src/features/item/core/search.ts#matching",
  ],
  law: {
    statement:
      "For every query text of at most 200 code points the Item list answers 200, and for every longer text it answers 400.",
    authority: `${NARROWING}: the length limit of q counts Unicode code points. src/http/route-input.ts, the q parameter: a string of at most 200 characters.`,
    limits: "No lone surrogate, which a URL cannot carry. The library holds one Item.",
  },
  histories: {
    arbitrary: array(string({ unit: "binary", maxLength: LIMIT + 10 }), {
      minLength: 1,
      maxLength: 8,
    }),
    fixedSeeds: [20_261_215],
    runs: 5,
    states: ["at the limit", "past the limit"],
    constructed: [
      {
        name: "the limit and one code point past it",
        enters: ["at the limit", "past the limit"],
        build: (): ReadonlyArray<string> => [
          '"'.repeat(LIMIT),
          "a".repeat(LIMIT + 1),
          `${"a".repeat(LIMIT - 1)}\u{1F600}`,
          `${"a".repeat(LIMIT)}\u{1F600}`,
          '" OR *',
          "NEAR(a b)",
        ],
      },
    ],
  },
  model: (queries) => queries.map((query) => owedStatus(query)),
  reached: (queries) => [
    ...(queries.some((query) => codePointsIn(query) === LIMIT) ? ["at the limit"] : []),
    ...(queries.some((query) => codePointsIn(query) > LIMIT) ? ["past the limit"] : []),
  ],
  driver: (queries, observe) => driven({ ...SEEDED, changed: [] }, queries, observe, statusOf),
  check: (_queries, trace, expected) =>
    differs(
      "saved",
      "no error",
      at(trace, "saved", z.number()),
      expected,
      "a query text got another status",
    ) ??
    differs(
      "changed",
      "no error",
      at(trace, "changed", z.number()),
      expected,
      "a query text got another status after the changes",
    ) ??
    pass,
  calibrations: [
    {
      name: "a query text answers 500",
      law: "no error",
      history: { constructed: "the limit and one code point past it" },
      corrupt: (trace) => trace.with(0, { checkpoint: "saved", value: 500 }),
    },
  ],
});
