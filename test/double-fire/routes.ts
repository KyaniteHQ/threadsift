import { z } from "zod";

import { selectorIn } from "../highlight-selector.ts";
import { passkeyDevice } from "../passkey-device.ts";
import {
  ChallengeSchema,
  OTHER_X_POST,
  PASSAGE,
  SITE,
  SessionSchema,
  TokenSchema,
  challengeFor,
  exportOf,
  itemOf,
  restoring,
  shrinking,
  xLink,
} from "./bases.ts";
import { OTHER_WEBHOOK, threadOf } from "./outside.ts";
import { asAgent, call, linesOfItem, ready } from "./scenario.ts";
import type { Scenario } from "./scenario.ts";
import { RESET_CODE, SETUP_CODE } from "./world.ts";
import type { World } from "./world.ts";

export const SUPPLIED = {
  title: "A Digest that the agent sent",
  topic: "Databases",
  tags: ["sqlite"],
  keyPoints: ["A file copy can tear a page."],
};

export const A_PAGE = {
  title: "A page",
  markdown: "The text that the browser read. ".repeat(40),
};

const CLAUDE_CODE = { provider: "claude-code", choice: "recommended" } as const;

const SITTING = "each sign-in is a session of its own";

const PRESSED = "each press asks the other side once more";

const LimitsSchema = z.object({
  itemLimitMicros: z.number(),
  dayLimitMicros: z.number(),
  checkLimitMicros: z.number(),
});

export const limitsOf = (world: World) => world.read(LimitsSchema, "GET", "/api/settings/x-api");

const WaitingSchema = z.object({
  links: z.array(z.object({ url: z.string(), claim: z.string().nullable() })),
});

async function claimOf(world: World): Promise<string | null> {
  const { links } = await world.read(WaitingSchema, "GET", "/api/waiting-links");

  return links.find(({ url }) => url.includes("gone.nowhere.test"))?.claim ?? null;
}

export const ROUTES: ReadonlyArray<Scenario> = [
  {
    name: "setup",
    covers: "POST /api/setup",
    base: "fresh",
    fire: call("POST", "/api/setup", { code: SETUP_CODE }),
  },
  {
    name: "activate",
    covers: "POST /api/owner-key/activate",
    base: "issued",
    again: SITTING,
    fire: call("POST", "/api/owner-key/activate", (facts) => ({ key: facts.key })),
  },
  {
    name: "login",
    covers: "POST /api/login",
    base: "owned",
    again: SITTING,
    fire: call("POST", "/api/login", (facts) => ({ key: facts.key })),
  },
  { name: "logout", covers: "POST /api/logout", base: "owned", fire: call("POST", "/api/logout") },
  {
    name: "logout all",
    covers: "POST /api/logout/all",
    base: "owned",
    fire: call("POST", "/api/logout/all"),
  },
  {
    name: "new owner key",
    covers: "POST /api/owner-key",
    base: "owned",
    fire: call("POST", "/api/owner-key", (facts) => ({ currentKey: facts.key })),
  },
  {
    name: "reset",
    covers: "POST /api/owner-key/reset",
    base: "library",
    fire: call("POST", "/api/owner-key/reset", { code: RESET_CODE, revokeTokens: true }),
    other: call("POST", "/api/owner-key/reset", { code: RESET_CODE }),
  },
  {
    name: "reset code",
    covers: "POST /api/owner-key/reset-code",
    base: "owned",
    only: "container",
    fire: call("POST", "/api/owner-key/reset-code"),
  },
  {
    name: "token",
    covers: "POST /api/tokens",
    base: "owned",
    again: "each answer shows a secret once, and the screen marks the one whose answer was lost",
    fire: call("POST", "/api/tokens", { name: "Shell", scopes: ["read", "add"] }),
  },
  {
    name: "revoke tokens",
    refuses: { call: "other", why: "it names an older list of tokens" },
    covers: "DELETE /api/tokens",
    base: "library",
    fire: call("DELETE", "/api/tokens", (facts) => ({ ids: [facts.tokenId, facts.spareId] })),
    other: call("DELETE", "/api/tokens", (facts) => ({ ids: [facts.spareId] })),
  },
  {
    name: "token budget",
    covers: "PATCH /api/tokens/:id",
    base: "library",
    fire: call("PATCH", "/api/tokens/:tokenId", { dailyBudget: 5 }),
    other: call("PATCH", "/api/tokens/:tokenId", { dailyBudget: null }),
  },
  {
    name: "revoke token",
    covers: "DELETE /api/tokens/:id",
    base: "library",
    fire: call("DELETE", "/api/tokens/:spareId"),
  },
  {
    name: "look",
    covers: "PATCH /api/settings/look",
    base: "owned",
    fire: call("PATCH", "/api/settings/look", { theme: "sepia", width: "wide" }),
    other: call("PATCH", "/api/settings/look", { theme: "dark" }),
  },
  {
    name: "first look",
    covers: "POST /api/settings/look/initialize",
    base: "owned",
    fire: call("POST", "/api/settings/look/initialize", { theme: "sepia", style: "desk" }),
    other: call("POST", "/api/settings/look/initialize", { theme: "dark", style: "field" }),
  },
  {
    name: "passkey challenge",
    covers: "POST /api/passkeys/challenge",
    base: "keyed",
    fire: call("POST", "/api/passkeys/challenge", (facts) => ({
      proof: { currentKey: facts.key },
      quiet: false,
    })),
  },
  {
    name: "passkey",
    covers: "POST /api/passkeys",
    base: "owned",
    arrange: async (world, facts) => {
      const challenge = await challengeFor(world, facts);
      const body = (device: ReturnType<typeof passkeyDevice>) => ({
        proof: { currentKey: facts.key },
        quiet: false,
        challenge,
        credential: device.created({ ...SITE, challenge }),
      });

      return { body: body(passkeyDevice()), second: body(passkeyDevice()) };
    },
    fire: call("POST", "/api/passkeys", (facts) => facts.body),
    other: call("POST", "/api/passkeys", (facts) => facts.second),
  },
  {
    name: "passkey confirm",
    covers: "POST /api/passkeys/confirm",
    base: "keyed",
    fire: call("POST", "/api/passkeys/confirm", { removes: null }),
  },
  {
    name: "passkey name",
    covers: "PATCH /api/passkeys/:id",
    base: "keyed",
    fire: call("PATCH", "/api/passkeys/:passkey", { name: "Laptop" }),
    other: call("PATCH", "/api/passkeys/:passkey", { name: "Phone" }),
  },
  {
    name: "passkey removal",
    covers: "DELETE /api/passkeys/:id",
    base: "keyed",
    fire: call("DELETE", "/api/passkeys/:passkey", (facts) => ({
      proof: { currentKey: facts.key },
    })),
  },
  {
    name: "passkey sign-in challenge",
    covers: "POST /api/login/passkey/challenge",
    base: "keyed",
    fire: call("POST", "/api/login/passkey/challenge"),
  },
  {
    name: "passkey sign-in",
    covers: "POST /api/login/passkey",
    base: "keyed",
    arrange: async (world, facts) => {
      const { challenge } = await world.read(
        ChallengeSchema,
        "POST",
        "/api/login/passkey/challenge",
      );

      return { body: { challenge, credential: facts.device.signed({ ...SITE, challenge }) } };
    },
    fire: call("POST", "/api/login/passkey", (facts) => facts.body),
  },
  {
    name: "paste",
    covers: "POST /api/v1/items",
    base: "library",
    fire: call("POST", "/api/v1/items", { url: "https://a.site.test/four" }),
    other: call("POST", "/api/v1/items", {
      url: "https://a.site.test/four?utm_source=mail",
      digest: SUPPLIED,
    }),
  },
  {
    name: "paste again",
    covers: "POST /api/v1/items",
    base: "library",
    fire: call("POST", "/api/v1/items", { url: "https://a.site.test/two" }),
  },
  {
    name: "paste with a token",
    says: [
      {
        why: "the link waits without its Digest, as the API description says",
        line: linesOfItem("a.site.test/five"),
        answer: /Not saved yet/u,
      },
    ],
    covers: "POST /api/v1/items",
    base: "library",
    arrange: ready(call("PATCH", "/api/tokens/:tokenId", { dailyBudget: 5 })),
    fire: asAgent("POST", "/api/v1/items", { url: "https://a.site.test/five", digest: SUPPLIED }),
    other: asAgent("POST", "/api/v1/items", {
      url: "https://a.site.test/five",
      digest: { ...SUPPLIED, title: "Another Digest" },
    }),
  },
  {
    name: "paste with room for one link",
    says: [
      {
        why: "a link that did not open waits, and is saved once the budget has room again",
        line: linesOfItem("a.site.test/room-", "~+-"),
        answer: /Not saved yet|refused/u,
      },
    ],
    covers: "POST /api/v1/items",
    base: "library",
    arrange: ready(call("PATCH", "/api/tokens/:tokenId", { dailyBudget: 1 })),
    fire: asAgent("POST", "/api/v1/items", { url: "https://a.site.test/room-one" }),
    other: asAgent("POST", "/api/v1/items", { url: "https://a.site.test/room-two" }),
  },
  {
    name: "batch and a link with room for one",
    says: [
      {
        why: "a link that did not open waits, and is saved once the budget has room again",
        line: linesOfItem("a.site.test/room-", "~+-"),
        answer: /Not saved yet|refused/u,
      },
    ],
    covers: "POST /api/v1/items/batch",
    base: "library",
    isPair: true,
    arrange: ready(call("PATCH", "/api/tokens/:tokenId", { dailyBudget: 1 })),
    fire: asAgent("POST", "/api/v1/items/batch", {
      links: [{ url: "https://a.site.test/room-one" }],
    }),
    other: asAgent("POST", "/api/v1/items", { url: "https://a.site.test/room-two" }),
  },
  {
    name: "paste a thread",
    covers: "POST /api/v1/items",
    base: "library",
    fire: asAgent("POST", "/api/v1/items", {
      url: xLink(OTHER_X_POST),
      content: threadOf(OTHER_X_POST),
      digest: SUPPLIED,
    }),
    other: asAgent("POST", "/api/v1/items", { url: xLink(OTHER_X_POST) }),
  },
  {
    name: "paste a page",
    covers: "POST /api/v1/items",
    base: "library",
    fire: call("POST", "/api/v1/items", {
      url: "https://a.site.test/page",
      page: A_PAGE,
    }),
  },
  {
    name: "paste a link that waits",
    covers: "POST /api/v1/items",
    base: "library",
    fire: call("POST", "/api/v1/items", { url: "https://late.site.test/page" }),
  },
  {
    name: "paste a link with no host",
    refuses: { call: "fire", why: "no website has the address, so nothing may be saved" },
    covers: "POST /api/v1/items",
    base: "library",
    fire: call("POST", "/api/v1/items", { url: "https://later.nowhere.test/page" }),
  },
  {
    name: "correct",
    covers: "PATCH /api/v1/items",
    base: "library",
    arrange: async (world, facts) => ({ revision: (await itemOf(world, facts.one)).revision }),
    fire: asAgent("PATCH", "/api/v1/items", (facts) => ({
      library: facts.library,
      changes: [
        {
          id: facts.one,
          revision: facts.revision,
          title: "A corrected title",
          topic: "Mammals",
          tags: ["fur"],
        },
      ],
    })),
    other: asAgent("PATCH", "/api/v1/items", (facts) => ({
      library: facts.library,
      changes: [{ id: facts.one, revision: facts.revision, title: "Another title" }],
    })),
  },
  {
    name: "digest again",
    covers: "POST /api/v1/items/:id/digest",
    base: "library",
    fire: call("POST", "/api/v1/items/:one/digest"),
  },
  {
    name: "opened",
    covers: "PUT /api/items/:id/opened",
    base: "library",
    fire: call("PUT", "/api/items/:one/opened"),
  },
  {
    name: "delete",
    covers: "DELETE /api/v1/items/:id",
    base: "library",
    fire: call("DELETE", "/api/v1/items/:one"),
  },
  {
    name: "guarded delete",
    covers: "POST /api/items/:id/delete",
    base: "library",
    arrange: async (world, facts) => ({
      body: {
        itemRevision: (await itemOf(world, facts.one)).revision,
        signIn: (await world.read(SessionSchema, "GET", "/api/session")).signIn,
        notAfter: Date.now() + 30_000,
      },
    }),
    fire: call("POST", "/api/items/:one/delete", (facts) => facts.body),
    other: call("PUT", "/api/items/:one/note", { body: "A changed note.", revision: 1 }),
  },
  {
    name: "highlight",
    covers: "POST /api/items/:id/highlights",
    base: "library",
    arrange: async (world, facts) => {
      const two = await itemOf(world, facts.two);
      const body = (passage: string) => ({
        target: { kind: "post" },
        revision: two.highlights.revisions.post,
        selector: selectorIn(two.postText ?? "", passage),
      });

      return {
        body: body(PASSAGE),
        second: body("the quokka that the article keeps for a later day"),
      };
    },
    fire: call("POST", "/api/items/:two/highlights", (facts) => facts.body),
    other: call("POST", "/api/items/:two/highlights", (facts) => facts.second),
  },
  {
    name: "highlight removal",
    covers: "DELETE /api/items/:id/highlights/:highlightId",
    base: "library",
    fire: call("DELETE", "/api/items/:one/highlights/:highlight", { noteRevision: 1 }),
    other: call("PUT", "/api/items/:one/highlights/:highlight/note", {
      body: "A later remark.",
      revision: 1,
    }),
  },
  {
    name: "highlight note",
    covers: "PUT /api/items/:id/highlights/:highlightId/note",
    base: "library",
    fire: call("PUT", "/api/items/:one/highlights/:highlight/note", {
      body: "A later remark.",
      revision: 1,
    }),
    other: call("PUT", "/api/items/:one/highlights/:highlight/note", {
      body: "A rival remark.",
      revision: 1,
    }),
  },
  {
    name: "note",
    covers: "PUT /api/items/:id/note",
    base: "library",
    fire: call("PUT", "/api/items/:one/note", { body: "A later note.", revision: 1 }),
    other: call("PUT", "/api/items/:one/note", { body: "A rival note.", revision: 1 }),
  },
  {
    name: "pasted text",
    covers: "PUT /api/items/:id/text",
    base: "library",
    arrange: async (world, facts) => ({ revision: (await itemOf(world, facts.reddit)).revision }),
    fire: call("PUT", "/api/items/:reddit/text", (facts) => ({
      text: "A second text of the post, pasted later.",
      revision: facts.revision,
    })),
    other: call("PUT", "/api/items/:reddit/text", (facts) => ({
      text: null,
      revision: facts.revision,
    })),
  },
  {
    name: "shorter text",
    covers: "POST /api/items/:id/replace-text",
    base: "library",
    outside: (world) => {
      world.outside.rule = shrinking;
    },
    fire: call("POST", "/api/items/:shrinks/replace-text"),
  },
  {
    name: "batch",
    says: [
      {
        why: "the answer refuses the link, which then waits without its Digest",
        line: linesOfItem("a.site.test/six"),
        answer: /refused|unknown-token/u,
      },
    ],
    mixes: "the Items and the cursor are two writes, and the first cursor stays",
    partial: {
      why: "the cursor is written last, so the next run sends the same page again",
      line: new RegExp(`^- imports |${linesOfItem("a.site.test/(?:six|seven)", "~-").source}`, "u"),
    },
    covers: "POST /api/v1/items/batch",
    base: "library",
    fire: asAgent("POST", "/api/v1/items/batch", {
      links: [
        { url: "https://a.site.test/six", digest: SUPPLIED },
        { url: "https://a.site.test/seven" },
        { url: "https://a.site.test/two" },
      ],
      import: { name: "reading-list", cursor: "page-1", previous: null },
    }),
    other: asAgent("POST", "/api/v1/items/batch", {
      links: [{ url: "https://a.site.test/eight" }],
      import: { name: "reading-list", cursor: "page-2", previous: null },
    }),
  },
  {
    name: "bookmark marker",
    covers: "PUT /api/imports/x-bookmarks-marker",
    base: "library",
    fire: asAgent("PUT", "/api/imports/x-bookmarks-marker", {
      cursor: "12,11",
      previousUpdatedAt: null,
    }),
    other: asAgent("PUT", "/api/imports/x-bookmarks-marker", {
      cursor: "14,13",
      previousUpdatedAt: null,
    }),
  },
  {
    name: "waiting link removal",
    refuses: { call: "other", why: "the link still has no website, and stays a Waiting link" },
    covers: "DELETE /api/waiting-links",
    base: "library",
    arrange: async (world) => ({ claim: await claimOf(world) }),
    fire: call("DELETE", "/api/waiting-links", ({ claim }) => ({
      url: "https://gone.nowhere.test/page",
      claim,
    })),
    other: call("POST", "/api/v1/items", { url: "https://gone.nowhere.test/page" }),
  },
  {
    name: "notice",
    covers: "POST /api/library-notices/dismiss",
    base: "library",
    fire: call("POST", "/api/library-notices/dismiss", { notice: "access", at: 1_803_895_200_000 }),
    other: call("POST", "/api/library-notices/dismiss", {
      notice: "access",
      at: 1_803_895_300_000,
    }),
  },
  {
    name: "notice of a tidying",
    covers: "POST /api/library-notices/dismiss",
    base: "library",
    fire: call("POST", "/api/library-notices/dismiss", ({ tidying }) => ({
      notice: "tidied",
      at: tidying,
    })),
    other: call("POST", "/api/tidyings/:tidying/undo"),
  },
  {
    name: "export",
    later: "an hour later the first Export is ready, so the replay asks for a new one",
    covers: "POST /api/export",
    base: "library",
    fire: call("POST", "/api/export"),
  },
  {
    name: "export again",
    later: "an hour later the first Export is ready, so the replay asks for a new one",
    covers: "POST /api/export",
    base: "exported",
    fire: call("POST", "/api/export"),
  },
  {
    name: "export removal",
    covers: "DELETE /api/export",
    base: "exported",
    loose: [
      {
        why: "a replaced Export is never shown, so the word that hides its failure changes nothing",
        line: /^~ exports .*: failure "cancelled" not (?:null|"replaced")$/u,
      },
    ],
    fire: call("DELETE", "/api/export?id=:exportId"),
    other: call("POST", "/api/export"),
  },
  {
    name: "export cancelled",
    covers: "DELETE /api/export",
    base: "library",
    arrange: async (world) => {
      await world.done("POST", "/api/export");

      return { exportId: await exportOf(world) };
    },
    fire: call("DELETE", "/api/export?id=:exportId"),
  },
  {
    name: "restore",
    covers: "POST /api/restore",
    base: "uploading",
    fire: call("POST", "/api/restore", (facts) => ({ bytes: facts.zip.length, parts: 1 })),
    other: call("POST", "/api/restore", { bytes: 1000, parts: 1 }),
  },
  {
    name: "restore part",
    covers: "PUT /api/restore/:id/parts/:part",
    base: "uploading",
    arrange: (world, facts) => restoring(world, facts, "begun"),
    fire: (world, facts) =>
      world.sendBytes("PUT", `/api/restore/${String(facts.restore)}/parts/1`, facts.zip),
  },
  {
    name: "restore start",
    covers: "POST /api/restore/:id/start",
    base: "uploading",
    arrange: (world, facts) => restoring(world, facts, "sent"),
    fire: call("POST", "/api/restore/:restore/start"),
    other: call("DELETE", "/api/restore/:restore"),
  },
  {
    name: "restore cancelled",
    covers: "DELETE /api/restore/:id",
    base: "uploading",
    arrange: (world, facts) => restoring(world, facts, "started"),
    fire: call("DELETE", "/api/restore/:restore"),
  },
  {
    name: "restore resumed",
    covers: "POST /api/restore/:id/resume",
    base: "uploading",
    arrange: async (world, facts) => {
      const held = await restoring(world, facts, "started");

      await world.exec(`update restores set state = 'paused' where id = ${String(held.restore)}`);
      await world.exec(
        "update jobs set state = 'done', claim_expires = null where kind = 'restore'",
      );
      world.messages.length = 0;

      return held;
    },
    fire: call("POST", "/api/restore/:restore/resume"),
    other: call("DELETE", "/api/restore/:restore"),
  },
  {
    name: "undo",
    covers: "POST /api/tidyings/:id/undo",
    base: "library",
    fire: call("POST", "/api/tidyings/:tidying/undo"),
  },
  {
    name: "provider",
    covers: "PUT /api/settings/ai",
    base: "library",
    fire: call("PUT", "/api/settings/ai", { provider: "grok-bot" }),
  },
  {
    name: "language",
    covers: "PUT /api/settings/ai/language",
    base: "library",
    fire: call("PUT", "/api/settings/ai/language", { language: "tr" }),
    other: call("PUT", "/api/settings/ai/language", { language: "de" }),
  },
  {
    name: "provider check",
    again: PRESSED,
    outside: (world) => {
      world.answerAtOnce();
    },
    covers: "POST /api/settings/ai/verify",
    base: "library",
    fire: call("POST", "/api/settings/ai/verify"),
  },
  {
    name: "github token",
    covers: "PUT /api/settings/github",
    base: "owned",
    fire: call("PUT", "/api/settings/github", { token: "github_pat_first" }),
    other: call("PUT", "/api/settings/github", { token: "github_pat_second" }),
  },
  {
    name: "github token removal",
    covers: "DELETE /api/settings/github",
    base: "owned",
    arrange: ready(call("PUT", "/api/settings/github", { token: "github_pat_first" })),
    fire: call("DELETE", "/api/settings/github"),
  },
  {
    name: "github check",
    covers: "POST /api/settings/github/verify",
    base: "owned",
    arrange: ready(call("PUT", "/api/settings/github", { token: "github_pat_first" })),
    fire: call("POST", "/api/settings/github/verify"),
  },
  {
    name: "bot address",
    covers: "PUT /api/settings/grok-bot",
    base: "library",
    fire: call("PUT", "/api/settings/grok-bot", { webhookUrl: OTHER_WEBHOOK, key: "other-key" }),
  },
  {
    name: "bot removal",
    covers: "DELETE /api/settings/grok-bot",
    base: "bot",
    arrange: ready((world) => world.done("PUT", "/api/settings/ai", CLAUDE_CODE)),
    fire: call("DELETE", "/api/settings/grok-bot"),
    other: call("PUT", "/api/settings/ai", { provider: "grok-bot" }),
  },
  {
    name: "bot test",
    again: PRESSED,
    covers: "POST /api/settings/grok-bot/test",
    base: "bot",
    fire: call("POST", "/api/settings/grok-bot/test"),
  },
  {
    name: "bot task test",
    again: PRESSED,
    outside: (world) => {
      world.answerAtOnce();
    },
    covers: "POST /api/settings/grok-bot/task-test",
    base: "bot",
    fire: call("POST", "/api/settings/grok-bot/task-test"),
  },
  {
    name: "bot token",
    covers: "POST /api/settings/bot-token",
    base: "bot",
    again: "each answer shows a secret once, and the owner revokes the one that is not used",
    fire: call("POST", "/api/settings/bot-token", { read: false }),
    other: call("POST", "/api/settings/bot-token", { read: true }),
  },
  {
    name: "bot updates",
    covers: "PUT /api/settings/bot-update",
    base: "bot",
    fire: call("PUT", "/api/settings/bot-update", { autoInstall: false }),
    other: call("PUT", "/api/settings/bot-update", { autoInstall: true }),
  },
  {
    name: "bot install",
    covers: "PUT /api/bot/install",
    base: "bot",
    arrange: async (world) => ({
      token: (await world.read(TokenSchema, "POST", "/api/settings/bot-token", { read: false }))
        .value,
    }),
    fire: asAgent("PUT", "/api/bot/install", { version: "bot-v2", skill: "bot-v2", refused: null }),
    other: asAgent("PUT", "/api/bot/install", {
      version: "bot-v1",
      skill: "bot-v1",
      refused: null,
    }),
  },
  {
    name: "x reader",
    covers: "PUT /api/settings/x",
    base: "x",
    fire: call("PUT", "/api/settings/x", { reader: "grok-bot" }),
    other: call("PUT", "/api/settings/x", { reader: "auto" }),
  },
  {
    name: "x token",
    covers: "PUT /api/settings/x-api",
    base: "x",
    fire: call("PUT", "/api/settings/x-api", { token: "second-token" }),
    other: call("PUT", "/api/settings/x-api", { token: "third-token" }),
  },
  {
    name: "x token removal",
    covers: "DELETE /api/settings/x-api",
    base: "x",
    fire: call("DELETE", "/api/settings/x-api"),
  },
  {
    name: "x limits",
    covers: "PUT /api/settings/x-api/limits",
    base: "x",
    arrange: async (world) => ({ limits: await limitsOf(world) }),
    fire: call("PUT", "/api/settings/x-api/limits", (facts) => ({
      ...facts.limits,
      dayLimitMicros: 2_500_000,
      previous: facts.limits,
    })),
    other: call("PUT", "/api/settings/x-api/limits", (facts) => ({
      ...facts.limits,
      dayLimitMicros: 2_000_000,
      previous: facts.limits,
    })),
  },
  {
    name: "x check",
    again: "each check that the owner starts is a read of its own",
    covers: "POST /api/settings/x-api/check",
    base: "x",
    fire: call("POST", "/api/settings/x-api/check"),
  },
  {
    name: "x verify",
    again: "each question for the balance is a read of its own",
    covers: "POST /api/settings/x-api/verify",
    base: "x",
    fire: call("POST", "/api/settings/x-api/verify"),
  },
  {
    name: "browser report",
    covers: "POST /api/browser-reports",
    base: "owned",
    fire: (world) =>
      world.send(
        "POST",
        "/api/browser-reports",
        [{ type: "crash", url: "https://instance.test/items/7", body: null }],
        "application/reports+json",
      ),
  },
  {
    name: "share",
    covers: "POST /share",
    base: "library",
    fire: (world) => world.sendForm("/share", { url: "https://a.site.test/shared" }),
  },
];
