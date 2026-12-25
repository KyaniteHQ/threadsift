import type { TestContext } from "vitest";

import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { DATABASE, openOn } from "./react-page.ts";

const { createElement } = await import("react");
const { DatabaseContext } = await import("../web/src/data/database-context.ts");

export async function drawnHook<Form>(
  page: Readonly<Element>,
  useForm: () => Form,
): Promise<{ readonly form: () => Form; readonly close: () => Promise<void> }> {
  let latest: Form | undefined;

  function Probe() {
    latest = useForm();

    return null;
  }

  const { close } = await openOn(
    page,
    createElement(DatabaseContext, { value: DATABASE }, createElement(Probe)),
  );

  return {
    form: () => {
      if (latest === undefined) throw new Error("the hook was not drawn");

      return latest;
    },
    close,
  };
}

type Answer = (path: string, init: RequestInit) => Promise<Response>;

let installed = false;

function standIn(t: TestContext, first: Answer) {
  if (installed) throw new Error("A fetch stand-in is already installed. Change its answer.");

  installed = true;
  t.onTestFinished(() => {
    installed = false;
  });

  let current = first;

  fetchStandIn((path, init) => current(path, init));

  return (next: Answer) => {
    current = next;
  };
}

type Plain = (path: string, init: RequestInit) => Response | Promise<Response>;

export function answering(t: TestContext, answer: Plain) {
  const swap = standIn(t, (path, init) => Promise.resolve(answer(path, init)));

  return (next: Plain) => {
    swap((path, init) => Promise.resolve(next(path, init)));
  };
}

async function behind(t: TestContext) {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  return { instance, swap: standIn(t, (path, init) => instance.request(path, init)) };
}

export async function losingAnswersOf(t: TestContext, writes: ReadonlyArray<string>) {
  const { instance, swap } = await behind(t);

  swap(async (path, init) => {
    const answer = await instance.request(path, init);

    if (init.method !== "GET" && writes.includes(path)) throw new TypeError("the answer was lost");

    return answer;
  });

  return {
    instance,
    answerAgain: () => {
      swap((path, init) => instance.request(path, init));
    },
  };
}
