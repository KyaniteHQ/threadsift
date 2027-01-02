import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";
import type { TestContext } from "vitest";

import { BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { WaitingLinksSchema } from "../src/core/contract/waiting-contract.ts";
import { dueTries } from "../src/core/waiting-links/waiting-rows.ts";
import { tokensWithRoom } from "../src/features/access/core/agent-token-budget.ts";
import { pasteLinksThenSaveCursor } from "../src/features/paste/core/batch-paste.ts";
import { linksBegun } from "../src/features/paste/core/links-held.ts";
import { saveItem } from "../src/features/paste/core/save-link.ts";
import { createAgentToken } from "./agent-token.ts";
import { codesOf, outcomesOf, storedItems } from "./batch-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import type { Instance } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { aliasesAt } from "./short-link-fixtures.ts";
import {
  answers,
  instanceBefore,
  leadsTo,
  numberedLink,
  page,
  removed,
  save,
  sweepAt,
  waitingFrom,
  waitingLinks,
  waitingPageAfter,
} from "./waiting-fixtures.ts";

const LATE = "https://late.test/page";

const FIXED = "https://fixed.test/page";

const NEW = "https://new.test/page";

const NEW_TODAY = "https://new.test/today";

const HOSTS = ["late.test", "fixed.test", "new.test", "site.test", "loop.test", "t.co"];

const PAGE = { title: "A page", markdown: "Text that somebody read in a tab.\n\n".repeat(20) };

const urls = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, at) => numberedLink(from - at));

const savedUrls = (instance: Instance) => storedItems(instance).map(({ url }) => url);

const waitingUrls = async (instance: Instance) =>
  (await waitingLinks(instance)).map(({ url }) => url);

describe("a Waiting link", () => {
  it("is tried for a day, then stays until the owner decides, and is never lost", async (t) => {
    const { instance, asked } = await instanceBefore(t, HOSTS, () => answers(502));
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
    const { instance } = await instanceBefore(t, HOSTS, () => (isBack ? page() : answers(502)));
    const start = Date.now();
    const later = start + 6 * MINUTE_MS;

    await save(instance, LATE);

    const { links } = await atClock(
      () => later,
      () => dueTries(instance.core.db, tokensWithRoom(instance.core.db, later), 10),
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
    const { instance } = await instanceBefore(t, HOSTS, () => answers(502));
    const claimedAt = (now: number) =>
      atClock(
        () => now,
        () => dueTries(instance.core.db, tokensWithRoom(instance.core.db, now), 10),
      );
    const start = Date.now();

    await save(instance, LATE);
    assert.equal((await claimedAt(start + DAY_MS)).links.length, 1);
    assert.equal((await claimedAt(start + DAY_MS + 2 * HOUR_MS)).links.length, 0);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [{ url: LATE, nextTryAt: null }]);
  });

  it.for([
    { how: "alone", send: (instance: Instance) => save(instance, FIXED) },
    {
      how: "under another spelling",
      send: (instance: Instance) => save(instance, `${FIXED.replace("https:", "http:")}/`),
    },
    {
      how: "in a list",
      send: (instance: Instance) =>
        instance.send("POST", "/api/v1/items/batch", { links: [{ url: FIXED }, { url: NEW }] }),
    },
    {
      how: "after an Export and a Restore",
      send: async (instance: Instance, t: TestContext) => {
        const { instance: target } = await instanceBefore(t, HOSTS, page);

        await startedRestore(target, await exportedZip(instance));
        await restoredDone(target);
        await save(target, FIXED);

        return target;
      },
    },
  ])(
    "goes when the page that its short link leads to is saved $how, and no other goes",
    async ({ send }, t) => {
      const [dead, other] = ["https://t.co/dead", "https://t.co/other"];
      let isBack = false;
      const { instance } = await instanceBefore(t, HOSTS, (url) => {
        if (url === dead) return leadsTo(FIXED);
        if (url === other) return leadsTo(LATE);

        return isBack ? page() : answers(404);
      });

      await save(instance, dead);
      await save(instance, other);
      await save(instance, LATE);
      assert.deepEqual(await waitingUrls(instance), [LATE, other, dead]);
      isBack = true;

      const sent = await send(instance, t);

      assert.deepEqual(await waitingUrls("core" in sent ? sent : instance), [LATE, other]);
    },
  );

  it("whose short link stops answering is still known to lead to its page", async (t) => {
    const short = "https://t.co/dead";
    let isDown = false;
    const { instance } = await instanceBefore(t, HOSTS, (url) => {
      if (url === short) return isDown ? answers(502) : leadsTo(FIXED);

      return isDown ? page() : answers(404);
    });

    await save(instance, short);
    isDown = true;
    await save(instance, short);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [{ state: "unreached" }]);
    await save(instance, FIXED);
    assert.deepEqual(await waitingUrls(instance), []);
  });

  it("comes back from an Export as the owner's own, without a try", async (t) => {
    const { instance } = await instanceBefore(t, HOSTS, () => answers(502));

    await save(instance, LATE);

    const [exported] = await waitingLinks(instance);
    const zip = await exportedZip(instance);
    const { instance: target, asked } = await instanceBefore(t, HOSTS, page);

    await startedRestore(target, zip);
    await restoredDone(target);
    assert.deepEqual(await waitingLinks(target), [{ ...exported, nextTryAt: null, claim: null }]);
    await sweepAt(target, Date.now() + DAY_MS);
    assert.deepEqual(asked(), []);
  });

  it("that a call did not get to is opened by the next sweeps, also days later", async (t) => {
    const { instance } = await instanceBefore(t, HOSTS, (url) =>
      url.endsWith("/end/end") ? page() : leadsTo(`${url}/end`),
    );
    const links = Array.from({ length: 100 }, (_, at) => `https://site.test/${String(at)}`);
    const answer = await instance.send("POST", "/api/v1/items/batch", {
      links: links.map((url) => ({ url })),
      import: { name: "list", cursor: "100" },
    });

    assert.equal(answer.status, 200, answer.body);

    const added = outcomesOf(answer).filter((outcome) => outcome === "added").length;

    assert.ok(added > 50 && added < 70, `${String(added)} added`);
    assert.equal(outcomesOf(answer).length, links.length);

    const waiting = await waitingLinks(instance);

    assert.equal(waiting.length, links.length - added);
    assert.equal(
      waiting.filter(({ state }) => state === "unopened").length,
      codesOf(answer).filter((code) => code === "unopened").length,
    );

    const days = Date.now() + 9 * DAY_MS;

    await sweepAt(instance, days);

    const saved = savedUrls(instance).length;

    assert.ok(saved > added);
    assert.equal((await waitingLinks(instance)).length, links.length - saved);
  });

  it("in a batch of an agent is told apart from the links that are gone, held or added", async (t) => {
    const { instance } = await instanceBefore(t, HOSTS, (url) => {
      if (url === LATE) return answers(502);

      return url === FIXED ? answers(404) : page();
    });
    const token = await createAgentToken(instance, "a batch a day", { dailyBudget: 7 });
    const known = "https://site.test/known";
    const sent = [NEW, FIXED, LATE, "https://nowhere.test/", "http://localhost/", known, NEW];

    await save(instance, known);

    const answer = await instance.sendWithToken(token.value, "POST", "/api/v1/items/batch", {
      links: sent.map((url) => ({ url })),
      import: { name: "list", cursor: "7" },
    });

    assert.deepEqual(BatchResponseSchema.parse(JSON.parse(answer.body)), {
      results: [
        { outcome: "added" },
        { outcome: "refused", code: "gone" },
        { outcome: "refused", code: "waiting" },
        { outcome: "refused", code: "gone" },
        { outcome: "refused" },
        { outcome: "known" },
        { outcome: "known" },
      ],
      import: { cursor: "7" },
    });
  });

  it("with redirects without end follows the schedule, and leaves room for the others", async (t) => {
    let isBack = false;
    const loops = Array.from({ length: 5 }, (_, at) => `https://loop.test/${String(at)}`);
    const { instance } = await instanceBefore(t, HOSTS, (url) => {
      if (url.startsWith("https://loop.test/")) return leadsTo(`${url}a`);

      return isBack ? page() : answers(502);
    });
    const start = Date.now();

    for (const url of [...loops, LATE]) await save(instance, url);

    instance.database.exec(
      "update waiting_links set state = 'unopened', day_started_at = null, last_tried_at = null, next_try_at = 1 where normalized_url like 'https://loop.test/%'",
    );
    isBack = true;

    for (let minute = 6; minute <= 10; minute += 1) {
      await sweepAt(instance, start + minute * MINUTE_MS);
    }

    assert.deepEqual(savedUrls(instance), [LATE]);

    for (let hour = 1; hour <= 27; hour += 1) await sweepAt(instance, start + hour * HOUR_MS);

    assert.deepEqual(
      (await waitingLinks(instance)).map(({ state, nextTryAt }) => ({ state, nextTryAt })),
      loops.map(() => ({ state: "unreached", nextTryAt: null })),
    );
  });

  it("stands on one page of the list, also when others come and go between two reads", async (t) => {
    const { instance } = await instanceBefore(t, HOSTS, () => answers(502));

    instance.database.script(waitingFrom(1, 120));

    const first = await instance.read("GET", "/api/waiting-links", WaitingLinksSchema);

    assert.deepEqual(
      first.links.map(({ url }) => url),
      urls(120, 71),
    );
    assert.partialDeepStrictEqual(first, { total: 120, triesAgain: true });
    assert.ok(first.next !== null);

    instance.database.script(waitingFrom(121, 125));
    instance.database.script(
      `delete from waiting_links where typed_url in ('${[120, 71, 60].map((number) => numberedLink(number)).join("','")}')`,
    );

    const second = await waitingPageAfter(instance, first.next);

    assert.deepEqual(
      second.links.map(({ url }) => url),
      [...urls(70, 61), ...urls(59, 20)],
    );
    assert.ok(second.next !== null);

    const last = await instance.send("GET", `/api/waiting-links?cursor=${second.next}`);

    assert.deepEqual(JSON.parse(last.body), {
      links: urls(19, 1).map((url) => ({
        url,
        state: "unopened",
        lastTriedAt: null,
        nextTryAt: 99_999_999_999_999,
        claim: null,
      })),
      next: null,
    });
    assert.equal((await instance.send("GET", "/api/waiting-links?cursor=newest")).status, 400);
  });

  it("keeps no user name and no password of its address", async (t) => {
    const { instance } = await instanceBefore(t, HOSTS, (url) => answers(url === LATE ? 502 : 404));

    await save(instance, LATE.replace("https://", "https://ada:quill@"));
    await save(instance, NEW.replace("https://", "https://ada:quill@"));
    assert.deepEqual(await waitingUrls(instance), [NEW, LATE]);
  });

  it.for([[], [FIXED]])(
    "that is a short link becomes one Item with one alias when it opens, with %j held",
    async (held, t) => {
      const short = "https://t.co/late";
      let isBack = false;
      const { instance } = await instanceBefore(t, HOSTS, (url) => {
        if (url !== short) return page();

        return isBack ? leadsTo(FIXED) : answers(502);
      });

      for (const url of held) await save(instance, url);
      assert.equal((await save(instance, short)).status, 202);
      assert.deepEqual(await waitingUrls(instance), [short]);
      isBack = true;
      await sweepAt(instance, Date.now() + 6 * MINUTE_MS);
      assert.deepEqual(savedUrls(instance), [FIXED]);
      assert.equal(aliasesAt(instance, short).length, 1);
      assert.deepEqual(await waitingLinks(instance), []);
    },
  );

  it.for([
    { by: "the sweep", again: (instance: Instance) => sweepAt(instance, Date.now() + HOUR_MS) },
    { by: "Try again", again: (instance: Instance) => save(instance, LATE) },
  ])("that leads to a private address when $by opens it says so", async ({ again }, t) => {
    let isBack = false;
    const { instance } = await instanceBefore(t, HOSTS, () =>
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
    const { instance, asked } = await instanceBefore(t, HOSTS, (url) =>
      isBack || url === NEW ? page() : answers(502),
    );
    const token = await createAgentToken(instance, "one a day", { dailyBudget: 1 });
    const send = (url: string) =>
      instance.sendWithToken(token.value, "POST", "/api/v1/items", { url });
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

    const swept = storedItems(instance).at(-1)?.id;

    assert.equal((await instance.send("DELETE", `/api/v1/items/${String(swept)}`)).status, 204);
    await atClock(
      () => noon + 14 * HOUR_MS,
      async () => {
        assert.equal((await send(NEW_TODAY)).status, 429);
      },
    );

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

describe("a Waiting link stored without the part after the # that names its page", () => {
  const ROUTED = "https://late.test/#/note/1";
  const FIRST_PAGE = "https://late.test/";

  const waitingSince = async (t: TestContext, status: () => number) => {
    const { instance } = await instanceBefore(t, HOSTS, () =>
      status() === 200 ? page() : answers(status()),
    );

    instance.database.exec(
      "insert into waiting_links (normalized_url, typed_url, state, day_started_at, last_tried_at, next_try_at) values (?, ?, 'unreached', ?2, ?2, ?2)".replaceAll(
        "?2",
        String(Date.now()),
      ),
      FIRST_PAGE,
      ROUTED,
    );

    return instance;
  };

  it("is removed by the address that the list shows, and by no other", async (t) => {
    const instance = await waitingSince(t, () => 502);

    await removed(instance, "https://late.test/#/note/2");
    assert.deepEqual(await waitingUrls(instance), [ROUTED]);
    await removed(instance, ROUTED);
    assert.deepEqual(await waitingUrls(instance), []);
  });

  it.for([
    { by: "Try again", again: (instance: Instance) => save(instance, ROUTED) },
    { by: "the sweep", again: (instance: Instance) => sweepAt(instance, Date.now() + HOUR_MS) },
    {
      by: "a list",
      again: (instance: Instance) =>
        instance.send("POST", "/api/v1/items/batch", {
          links: [{ url: ROUTED }, { url: NEW }, { url: FIXED }],
        }),
    },
  ])("stays one row while $by fails, and goes when it opens", async ({ again }, t) => {
    let status = 502;
    const instance = await waitingSince(t, () => status);

    await again(instance);
    assert.equal((await waitingUrls(instance)).filter((url) => url === ROUTED).length, 1);
    status = 200;
    await again(instance);
    await sweepAt(instance, Date.now() + 2 * HOUR_MS);
    assert.ok(savedUrls(instance).includes(ROUTED));
    assert.deepEqual(await waitingUrls(instance), []);
  });

  it("goes when Fix address replaces it", async (t) => {
    const instance = await waitingSince(t, () => 200);

    assert.equal((await save(instance, FIXED, ROUTED)).status, 201);
    assert.deepEqual(await waitingUrls(instance), []);
    assert.deepEqual(savedUrls(instance), [FIXED]);
  });

  it("stays when an agent token names it as the address that its link replaces", async (t) => {
    const instance = await waitingSince(t, () => 200);
    const token = await createAgentToken(instance, "adds");
    const { status } = await instance.sendWithToken(token.value, "POST", "/api/v1/items", {
      url: FIXED,
      replaces: ROUTED,
    });

    assert.equal(status, 201);
    assert.deepEqual(await waitingUrls(instance), [ROUTED]);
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
  const { status } = await instance.send("POST", "/api/v1/items", { url: NEW, page: PAGE });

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
    name: "the Extension saves the new address while its Fix address is refused",
    refused: true,
    first: pasted(NEW, LATE),
    meanwhile: withPage,
    items: [NEW],
    waiting: [STILL_LATE],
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

    const { instance } = await instanceBefore(t, HOSTS, async () => {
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

const between = (instance: Instance, act: () => void) => {
  const { db } = instance.core;
  const written = db.batch.bind(db);

  vi.spyOn(db, "batch").mockImplementationOnce(async (writes) => {
    const results = await written(writes);

    act();

    return results;
  });
};

const holding = async (t: TestContext) => {
  const { instance } = await instanceBefore(t, HOSTS, (url) =>
    url === LATE ? answers(502) : page(),
  );

  await save(instance, FIXED);
  await save(instance, LATE);

  return instance;
};

const corrected = (instance: Instance) =>
  saveItem(instance.core, {
    pasted: FIXED,
    existing: "refresh",
    addedByToken: null,
    replaces: LATE,
  });

describe("a call for a link that the library holds changes nothing after another call decided", () => {
  it.for([
    {
      name: "a newer try of the old address",
      act: (instance: Instance) => {
        instance.database.exec("update waiting_links set claim = 'newer'");
      },
      answer: { kind: "saved", created: false },
    },
    { name: "a Restore", act: restored, answer: { kind: "restoring" } },
  ])("Fix address leaves the old link after $name", async ({ act, answer }, t) => {
    const instance = await holding(t);

    between(instance, () => void act(instance));
    assert.partialDeepStrictEqual(await corrected(instance), answer);
    assert.deepEqual(await waitingUrls(instance), [LATE]);
  });

  it("Fix address leaves the old link when a newer try took the new one", async (t) => {
    let act: (() => Promise<object>) | null = null;
    const { instance } = await instanceBefore(t, HOSTS, async () => {
      await act?.();

      return answers(502);
    });

    await save(instance, LATE);
    await save(instance, NEW);
    act = () => linksBegun(instance.core.db, [NEW]);
    await save(instance, NEW, LATE);
    assert.deepEqual(await waitingUrls(instance), [NEW, LATE]);
  });

  it("a library that a Restore brought gets no cursor of a batch", async (t) => {
    const instance = await holding(t);

    between(instance, () => {
      between(instance, () => void restored(instance));
    });
    assert.deepEqual(
      await pasteLinksThenSaveCursor(
        instance.core,
        [{ url: FIXED }],
        { kind: "owner" },
        { name: "list", cursor: "1", previous: null },
      ),
      { kind: "restoring" },
    );
    assert.equal(instance.database.rowCount("imports"), 0);
  });

  it("an Item that a Restore brought is not the answer to a link of the library before", async (t) => {
    let act: (() => Promise<void>) | null = null;
    const { instance } = await instanceBefore(t, HOSTS, async () => {
      await act?.();

      return page();
    });

    act = async () => {
      act = null;
      await withPage(instance);
      await restored(instance);
    };
    assert.equal((await save(instance, NEW)).status, 503);
  });
});
