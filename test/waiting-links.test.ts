import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { dueTries } from "../src/core/waiting-links/waiting-rows.ts";
import { waitingTokens } from "../src/features/access/core/agent-token-budget.ts";
import { createAgentToken } from "./agent-token.ts";
import { outcomesOf, storedItems } from "./batch-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import type { Instance } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { aliasesAt } from "./short-link-fixtures.ts";
import {
  answers,
  instanceBefore,
  leadsTo,
  page,
  removed,
  save,
  sweepAt,
  waitingLinks,
} from "./waiting-fixtures.ts";

const LATE = "https://late.test/page";

const FIXED = "https://fixed.test/page";

const NEW = "https://new.test/page";

const PAGE = { title: "A page", markdown: "Text that somebody read in a tab.\n\n".repeat(20) };

const savedUrls = (instance: Instance) => storedItems(instance).map(({ url }) => url);

const waitingUrls = async (instance: Instance) =>
  (await waitingLinks(instance)).map(({ url }) => url);

describe("a Waiting link", () => {
  it("is tried for a day, then stays until the owner decides, and is never lost", async (t) => {
    const { instance, asked } = await instanceBefore(t, () => answers(502));
    const start = Date.now();

    await atClock(
      () => start,
      () => save(instance, LATE),
    );

    const tried: Array<number> = [];

    for (let minute = 1; minute <= (3 * DAY_MS) / MINUTE_MS; minute += 1) {
      const before = asked().length;

      await sweepAt(instance, start + minute * MINUTE_MS);

      if (asked().length > before) tried.push(minute);
    }

    assert.deepEqual(tried, [5, 30, 2 * 60, 6 * 60, 12 * 60, 24 * 60]);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [
      { url: LATE, state: "unreached", nextTryAt: null },
    ]);
  });

  it("is tried again after a run that stopped half way, and still opens after a long stop", async (t) => {
    let isBack = false;
    const { instance } = await instanceBefore(t, () => (isBack ? page() : answers(502)));
    const start = Date.now();
    const later = start + 6 * MINUTE_MS;

    await save(instance, LATE);

    const { links } = await atClock(
      () => later,
      () => dueTries(instance.core.db, waitingTokens(instance.core.db, later), 10),
    );

    assert.equal(links.length, 1);
    isBack = true;
    await sweepAt(instance, later + MINUTE_MS);
    assert.deepEqual(savedUrls(instance), []);
    await sweepAt(instance, later + 11 * MINUTE_MS);
    assert.deepEqual(savedUrls(instance), [LATE]);
    assert.deepEqual(await waitingLinks(instance), []);
  });

  it("whose every try stops half way is given up after a day", async (t) => {
    const { instance } = await instanceBefore(t, () => answers(502));
    const claimedAt = (now: number) =>
      atClock(
        () => now,
        () => dueTries(instance.core.db, waitingTokens(instance.core.db, now), 10),
      );
    const start = Date.now();

    await save(instance, LATE);
    assert.equal((await claimedAt(start + DAY_MS)).links.length, 1);
    assert.equal((await claimedAt(start + DAY_MS + 2 * HOUR_MS)).links.length, 0);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [{ url: LATE, nextTryAt: null }]);
  });

  it("comes back from an Export as the owner's own, without a try", async (t) => {
    const { instance } = await instanceBefore(t, () => answers(502));

    await save(instance, LATE);

    const [exported] = await waitingLinks(instance);
    const zip = await exportedZip(instance);
    const { instance: target, asked } = await instanceBefore(t, page);

    await startedRestore(target, zip);
    await restoredDone(target);
    assert.deepEqual(await waitingLinks(target), [{ ...exported, nextTryAt: null }]);
    await sweepAt(target, Date.now() + DAY_MS);
    assert.deepEqual(asked(), []);
  });

  it("that a call did not get to is opened by the next sweeps, also days later", async (t) => {
    const { instance } = await instanceBefore(t, (url) =>
      url.endsWith("/end/end") ? page() : leadsTo(`${url}/end`),
    );
    const links = Array.from({ length: 100 }, (_, at) => `https://site.test/${String(at)}`);
    const answer = await instance.send("POST", "/api/items/batch", {
      links: links.map((url) => ({ url })),
      import: { name: "list", cursor: "100" },
    });

    assert.equal(answer.status, 200, answer.body);

    const added = outcomesOf(answer).filter((outcome) => outcome === "added").length;

    assert.ok(added > 50 && added < 70, `${String(added)} added`);
    assert.equal(outcomesOf(answer).length, links.length);
    assert.equal((await waitingLinks(instance)).length, links.length - added);

    const days = Date.now() + 9 * DAY_MS;

    await sweepAt(instance, days);

    const saved = savedUrls(instance).length;

    assert.ok(saved > added);
    assert.equal((await waitingLinks(instance)).length, links.length - saved);
  });

  it("that is a short link becomes one Item with one alias when it opens", async (t) => {
    const short = "https://t.co/late";
    let isBack = false;
    const { instance } = await instanceBefore(t, (url) => {
      if (url !== short) return page();

      return isBack ? leadsTo(FIXED) : answers(502);
    });

    assert.equal((await save(instance, short)).status, 202);
    assert.deepEqual(await waitingUrls(instance), [short]);
    isBack = true;
    await sweepAt(instance, Date.now() + 6 * MINUTE_MS);
    assert.deepEqual(savedUrls(instance), [FIXED]);
    assert.equal(aliasesAt(instance, short).length, 1);
    assert.deepEqual(await waitingLinks(instance), []);
  });

  it.for([
    { by: "the sweep", again: (instance: Instance) => sweepAt(instance, Date.now() + HOUR_MS) },
    { by: "Try again", again: (instance: Instance) => save(instance, LATE) },
  ])("that leads to a private address when $by opens it says so", async ({ again }, t) => {
    let isBack = false;
    const { instance } = await instanceBefore(t, () =>
      isBack ? leadsTo("http://127.0.0.1/admin") : answers(502),
    );

    await save(instance, LATE);
    isBack = true;
    await again(instance);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [
      { url: LATE, state: "refused", nextTryAt: null },
    ]);
  });

  it("of an agent waits for the next day of its budget, and is not tried any more without its token", async (t) => {
    let isBack = false;
    const { instance, asked } = await instanceBefore(t, (url) =>
      isBack || url === NEW ? page() : answers(502),
    );
    const token = await createAgentToken(instance, "one a day", { dailyBudget: 1 });
    const send = (url: string) =>
      instance.sendWithToken(token.value, "POST", "/api/items", { url });
    const noon = Math.ceil(Date.now() / DAY_MS) * DAY_MS + 12 * HOUR_MS;

    await atClock(
      () => noon,
      async () => {
        assert.equal((await send(LATE)).status, 202);
        assert.equal((await send(NEW)).status, 201);
      },
    );
    isBack = true;

    const before = asked().length;

    await sweepAt(instance, noon + HOUR_MS);
    assert.equal(asked().length, before);
    assert.deepEqual(savedUrls(instance), [NEW]);
    await sweepAt(instance, noon + 13 * HOUR_MS);
    assert.deepEqual(savedUrls(instance), [NEW, LATE]);

    isBack = false;
    await atClock(
      () => noon + 2 * DAY_MS,
      () => send(FIXED),
    );
    assert.equal((await instance.send("DELETE", `/api/tokens/${String(token.id)}`)).status, 204);

    const last = asked().length;

    await sweepAt(instance, noon + 2 * DAY_MS + HOUR_MS);
    assert.equal(asked().length, last);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [{ url: FIXED, nextTryAt: null }]);
  });
});

type Act = (instance: Instance) => Promise<void>;

interface Race {
  readonly name: string;
  readonly refused?: true;
  readonly first: Act;
  readonly meanwhile: Act;
  readonly items: ReadonlyArray<string>;
  readonly waiting: ReadonlyArray<{ readonly url: string; readonly state: string }>;
}

const SECOND = `${NEW}#again`;

const STILL_LATE = { url: LATE, state: "unreached" };

const swept: Act = (instance) => sweepAt(instance, Date.now() + 6 * MINUTE_MS);

const pasted =
  (url: string, replaces?: string): Act =>
  async (instance) => {
    await save(instance, url, replaces);
  };

const unlisted: Act = async (instance) => {
  assert.equal((await removed(instance, LATE)).status, 204);
};

const withPage: Act = async (instance) => {
  const { status } = await instance.send("POST", "/api/items", { url: NEW, page: PAGE });

  assert.equal(status, 201);
};

const restored: Act = (instance) => {
  instance.database.exec("update database_identity set value = 'restored'");

  return Promise.resolve();
};

const RACES: ReadonlyArray<Race> = [
  {
    name: "Remove while the sweep opens it",
    first: swept,
    meanwhile: unlisted,
    items: [],
    waiting: [],
  },
  {
    name: "Remove while the sweep is refused",
    refused: true,
    first: swept,
    meanwhile: unlisted,
    items: [],
    waiting: [],
  },
  {
    name: "Remove while Try again opens it",
    first: pasted(LATE),
    meanwhile: unlisted,
    items: [],
    waiting: [],
  },
  {
    name: "Try again saves it while the sweep is refused",
    refused: true,
    first: swept,
    meanwhile: pasted(LATE),
    items: [LATE],
    waiting: [],
  },
  {
    name: "the Extension saves a new link while its paste is refused",
    refused: true,
    first: pasted(NEW),
    meanwhile: withPage,
    items: [NEW],
    waiting: [STILL_LATE],
  },
  {
    name: "a second paste of a new link waits before the first is refused",
    refused: true,
    first: pasted(NEW),
    meanwhile: pasted(SECOND),
    items: [],
    waiting: [{ url: SECOND, state: "unreached" }, STILL_LATE],
  },
  {
    name: "Fix address while the sweep opens the old one",
    first: swept,
    meanwhile: pasted(FIXED, LATE),
    items: [FIXED],
    waiting: [],
  },
  {
    name: "a second Fix address ends before the first",
    first: pasted(NEW, LATE),
    meanwhile: pasted(FIXED, LATE),
    items: [FIXED],
    waiting: [],
  },
  {
    name: "a Restore replaces the library while a new link opens",
    first: pasted(NEW),
    meanwhile: restored,
    items: [],
    waiting: [STILL_LATE],
  },
  {
    name: "a Restore replaces the library while a new link is refused",
    refused: true,
    first: pasted(NEW),
    meanwhile: restored,
    items: [],
    waiting: [STILL_LATE],
  },
];

describe("a late answer changes nothing that another call decided meanwhile", () => {
  it.for(RACES)("$name", async ({ refused, first, meanwhile, items, waiting }, t) => {
    let isBack = false;
    let act: (() => Promise<void>) | null = null;

    const { instance } = await instanceBefore(t, async () => {
      if (!isBack) return answers(502);

      const now = act;

      act = null;
      await now?.();

      if (now !== null && refused === true) return answers(404);

      return now === null && waiting[0]?.url === SECOND ? answers(502) : page();
    });

    await save(instance, LATE);
    isBack = true;
    act = () => meanwhile(instance);
    await first(instance);

    assert.equal(act, null, "the first call opened the link");
    assert.deepEqual(savedUrls(instance), items);
    assert.deepEqual(
      (await waitingLinks(instance)).map(({ url, state }) => ({ url, state })),
      waiting,
    );
  });
});
