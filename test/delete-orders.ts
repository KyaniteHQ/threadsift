import { array, constant, constantFrom, oneof, record } from "fast-check";
import type { Arbitrary } from "fast-check";

import type { DeletingTab } from "./deleting-tab.ts";

export const FIRST = 4;

export const SECOND = 5;

type Step =
  | { readonly kind: "press" | "keep" | "delete elsewhere"; readonly id: number }
  | { readonly kind: "arrive" | "answer" | "lose" | "serve" | "commit"; readonly at: number }
  | { readonly kind: "pass" | "sleep"; readonly ms: number }
  | {
      readonly kind:
        | "write"
        | "release"
        | "page hides"
        | "sign in elsewhere"
        | "session ends"
        | "sees the sign-in"
        | "another library"
        | "opens again";
    };

async function taken(tab: DeletingTab, step: Step): Promise<void> {
  const { instance } = tab;

  switch (step.kind) {
    case "press":
      tab.press(step.id);
      break;
    case "keep":
      tab.keep(step.id);
      break;
    case "delete elsewhere":
      instance.remove(step.id);
      break;
    case "arrive":
    case "answer":
    case "lose":
      tab.travelling.at(step.at)?.[step.kind]();
      break;
    case "serve":
      tab.served(step.at);
      break;
    case "commit":
      tab.travelling.at(step.at)?.arrive();
      tab.travelling.at(step.at)?.lose();
      break;
    case "pass":
    case "sleep":
      await tab[step.kind](step.ms);
      break;
    case "write":
      instance.revision += 1;
      break;
    case "release":
      instance.oldRelease = !instance.oldRelease;
      break;
    case "page hides":
      tab.pageHides();
      break;
    case "sign in elsewhere":
      instance.signIn();
      break;
    case "session ends":
      instance.signOut();
      break;
    case "sees the sign-in":
      tab.signIn = instance.cookie;
      break;
    case "another library":
      instance.replaceLibrary();
      break;
    case "opens again":
      tab.opensAgain();
      break;
    default:
      step satisfies never;
  }
}

const id = constantFrom(FIRST, SECOND);

const at = constantFrom(-1, -1, -1, -2, -3);

const step: Arbitrary<Step> = oneof(
  { weight: 5, arbitrary: record({ kind: constant("press"), id }) },
  { weight: 1, arbitrary: record({ kind: constantFrom("keep", "delete elsewhere"), id }) },
  {
    weight: 8,
    arbitrary: record({
      kind: constantFrom("serve", "serve", "commit", "lose", "arrive", "answer"),
      at,
    }),
  },
  {
    weight: 8,
    arbitrary: record({
      kind: constant("pass"),
      ms: constantFrom(1, 1000, 7999, 8000, 8000, 10_000, 10_000, 30_000),
    }),
  },
  {
    weight: 1,
    arbitrary: record({
      kind: constant("sleep"),
      ms: constantFrom(5000, 18_001, 30_000, 120_000),
    }),
  },
  { weight: 2, arbitrary: record({ kind: constant("write") }) },
  {
    weight: 2,
    arbitrary: record({
      kind: constantFrom(
        "release",
        "page hides",
        "sign in elsewhere",
        "session ends",
        "sees the sign-in",
        "another library",
        "opens again",
      ),
    }),
  },
);

export const orders = array(step, { minLength: 4, maxLength: 24 });

export async function inTurn(tab: DeletingTab, steps: ReadonlyArray<Step>): Promise<void> {
  const [next, ...rest] = steps;

  if (next === undefined) return;

  await taken(tab, next);
  await tab.pass(0);
  tab.check();
  await inTurn(tab, rest);
}
