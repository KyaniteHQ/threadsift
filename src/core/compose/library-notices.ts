import { desc, min, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { newAccessReads } from "../../features/access/core/new-access.ts";
import { openedGrokBot } from "../../features/ai/core/grok-bot-settings.ts";
import type { OpenedGrokBot } from "../../features/ai/core/grok-bot-settings.ts";
import { COPY_GONE } from "../../features/backup/core/daily-copy-check.ts";
import { copyReads, copyStatusOf } from "../../features/backup/core/daily-copy-status.ts";
import { githubAuthOf } from "../../features/github/core/github-credential.ts";
import type { GithubAuth } from "../../features/github/core/github-credential.ts";
import { lostTextsRead } from "../../features/item/core/text-check.ts";
import { xApiAuthOf } from "../../features/x/core/x-api-token.ts";
import type { XApiAuth } from "../../features/x/core/x-api-token.ts";
import { X_REMOVED, checkRead, removedPostsOf } from "../../features/x/core/x-check-state.ts";
import { xReaderRead } from "../../features/x/core/x-settings.ts";
import { AiRefusalSchema } from "../contract/ai-contract.ts";
import { COPY_SETTINGS } from "../contract/daily-copy-contract.ts";
import type { DailyCopy } from "../contract/daily-copy-contract.ts";
import {
  ACCESS_SHOWN_MS,
  BOOKMARKS_LATE_MS,
  SAFE_WITHOUT_COPY_MS,
  SORTING,
  WORK_STOPPED_MS,
} from "../contract/notice-contract.ts";
import type { CopyTrouble, DismissNotice, LibraryNotice } from "../contract/notice-contract.ts";
import type { ServiceTrouble } from "../contract/waiting-contract.ts";
import type { XReadNote } from "../contract/x-read-note.ts";
import type { XReaderChoice } from "../contract/x-settings-contract.ts";
import { SWEEP_TASK, lastRunOf, notedRun, runsNamed } from "../jobs/scheduled-run.ts";
import type { Database, RowsOf } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import type { Ports } from "../kernel/ports.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { among, keptLongEnough } from "../kernel/sql-expressions.ts";
import { holdsNoRestore } from "../library-hold/restore-hold.ts";
import { jobOpen } from "../schema/job-tables.ts";
import {
  aiTasks,
  bookmarkWindow,
  githubSettings,
  grokBotSettings,
  items,
  jobs,
  scheduledRuns,
  xApiSettings,
} from "../schema/schema.ts";

type NoticePorts = Pick<Ports, "config" | "crypto" | "db" | "secrets">;

const FAILED_IN_A_ROW = 3;

const TASKS_READ = 2000;

const SEEN = "seen/";

const seen = (notice: DismissNotice["notice"]) => `${SEEN}${notice}`;

function sortingRead(db: Database) {
  const recent = sql`${aiTasks.id} > (select max(${aiTasks.id}) from ${aiTasks}) - ${TASKS_READ}`;
  const failed = sql`${aiTasks.state} = 'failed' and ${among(aiTasks.refusal, AiRefusalSchema.options)}`;

  return db
    .select({ id: aiTasks.id, kind: aiTasks.kind, state: aiTasks.state })
    .from(aiTasks)
    .where(
      sql`${recent} and ${providerSet()} and ${among(aiTasks.kind, SORTING)} and (${aiTasks.state} = 'done' or (${failed}))`,
    )
    .orderBy(desc(aiTasks.id));
}

function workRead(db: Database, now: number) {
  const before = (at: typeof jobs.nextAttemptAt | typeof items.savedAt) =>
    keptLongEnough(at, WORK_STOPPED_MS, now);
  const other = alias(jobs, "other");
  const blocked = sql`exists (select 1 from ${jobs} ${sql.identifier("other")} where ${other.itemId} = ${jobs.itemId} and ${other.id} <> ${jobs.id} and ${jobOpen(other.state)} and ${other.nextAttemptAt} > ${now - WORK_STOPPED_MS})`;
  const waits = sql`exists (select 1 from ${jobs} where ${jobs.state} = 'queued' and ${before(jobs.nextAttemptAt)} and not ${blocked})`;
  const runs = sql`exists (select 1 from ${jobs} where ${jobs.state} = 'running' and ${jobs.claimExpires} > ${now})`;

  return db
    .select({
      sweptAt: sql<number | null>`${lastRunOf(SWEEP_TASK)}`.as("swept_at"),
      started: sql<boolean>`exists (select 1 from ${items} where ${before(items.savedAt)})`
        .mapWith(Boolean)
        .as("started"),
      stuck: sql<boolean>`${waits} and not ${runs} and ${holdsNoRestore(db)}`
        .mapWith(Boolean)
        .as("stuck"),
    })
    .from(sql`(select 1) as one`);
}

export function noticeReads(
  ports: Readonly<NoticePorts>,
  session: string | undefined,
  now: number,
) {
  const { config, crypto, db } = ports;
  const accessSince = sql`max(coalesce(${lastRunOf(seen("access"))}, 0), ${now - ACCESS_SHOWN_MS})`;

  return [
    workRead(db, now),
    db
      .select({ task: scheduledRuns.task, at: scheduledRuns.lastRunAt })
      .from(scheduledRuns)
      .where(
        sql`${runsNamed(X_REMOVED)} or ${runsNamed(SEEN)} or ${scheduledRuns.task} = ${COPY_GONE}`,
      ),
    db.select({ sealed: xApiSettings.sealedToken }).from(xApiSettings),
    db.select().from(grokBotSettings),
    db.select().from(githubSettings),
    xReaderRead(db),
    checkRead(db, "schedule"),
    sortingRead(db),
    db.select({ at: bookmarkWindow.updatedAt }).from(bookmarkWindow),
    db.select({ since: min(items.savedAt) }).from(items),
    lostTextsRead(db),
    ...newAccessReads(db, crypto, session, accessSince),
    ...copyReads(db, config, now),
  ] as const;
}

type NoticeRows = RowsOf<ReturnType<typeof noticeReads>>;

type Runs = NoticeRows[1];

function dismissedAt(runs: Runs, notice: DismissNotice["notice"]): number {
  return runs.find(({ task }) => task === seen(notice))?.at ?? 0;
}

function workNotice(
  [work]: NoticeRows[0],
  startedAt: number,
  now: number,
): ReadonlyArray<LibraryNotice> {
  const longAgo = now - WORK_STOPPED_MS;

  if (work === undefined || startedAt >= longAgo) return [];

  const { sweptAt, started, stuck } = work;
  const late = sweptAt === null ? started : sweptAt < longAgo;

  return late || stuck ? [{ notice: "work-stopped", since: late ? sweptAt : null }] : [];
}

function keyNotices(
  {
    api,
    bot,
    github,
    reader,
  }: Readonly<{
    api: XApiAuth;
    bot: OpenedGrokBot | null;
    github: GithubAuth;
    reader: XReaderChoice;
  }>,
  services: ReadonlyArray<ServiceTrouble>,
): ReadonlyArray<LibraryNotice> {
  const isSaid = (cause: XReadNote) =>
    services.some((each) => "cause" in each && each.cause === cause);
  const paid = reader === "auto" && api.kind === "token";

  return [
    ...(api.kind === "unreadable" && !isSaid("api-key-unopened")
      ? [{ notice: "key", key: "x-api", paid: false } as const]
      : []),
    ...(bot?.key === null && !isSaid("bot-key-unopened")
      ? [{ notice: "key", key: "grok-bot", paid } as const]
      : []),
    ...(github.kind === "unreadable"
      ? [{ notice: "key", key: "github", paid: false } as const]
      : []),
  ];
}

function copyTroubleOf(copy: DailyCopy): CopyTrouble | null {
  if (copy.state === "not-set-up") {
    return copy.missing.length < COPY_SETTINGS.length ? "half-set-up" : null;
  }

  if (copy.problem !== null && copy.problem !== "failed") return copy.problem;

  return copy.overdue ? "overdue" : null;
}

function copyNotices(
  copy: DailyCopy,
  runs: Runs,
  since: number,
  now: number,
): ReadonlyArray<LibraryNotice> {
  const trouble = copyTroubleOf(copy);
  const goneAt = runs.find(({ task }) => task === COPY_GONE)?.at ?? 0;
  const unsafe =
    copy.state === "not-set-up" &&
    trouble === null &&
    since < now - SAFE_WITHOUT_COPY_MS &&
    dismissedAt(runs, "no-copy") === 0;

  return [
    ...(trouble === null ? [] : [{ notice: "daily-copy", trouble } as const]),
    ...(goneAt > dismissedAt(runs, "copy-gone")
      ? [{ notice: "copy-gone", at: goneAt } as const]
      : []),
    ...(unsafe ? [{ notice: "no-copy", at: now } as const] : []),
  ];
}

function sortingNotices(
  tasks: NoticeRows[7],
  runs: Runs,
  services: ReadonlyArray<ServiceTrouble>,
): ReadonlyArray<LibraryNotice> {
  if (services.some(({ service }) => service === "provider")) return [];

  return SORTING.flatMap((work) => {
    const last = tasks.filter(({ kind }) => kind === work).slice(0, FAILED_IN_A_ROW);
    const at = last[0]?.id ?? 0;
    const keepsFailing =
      last.length === FAILED_IN_A_ROW && last.every(({ state }) => state === "failed");

    return keepsFailing && at > dismissedAt(runs, work) ? [{ notice: work, at } as const] : [];
  });
}

function bookmarkNotice(at: number, runs: Runs, now: number): ReadonlyArray<LibraryNotice> {
  return at < now - BOOKMARKS_LATE_MS && dismissedAt(runs, "bookmarks") < at
    ? [{ notice: "bookmarks", at }]
    : [];
}

function removedNotice(runs: Runs): ReadonlyArray<LibraryNotice> {
  const dismissed = dismissedAt(runs, "x-removed");
  const removed = runs.filter(({ task, at }) => task.startsWith(X_REMOVED) && at > dismissed);

  if (removed.length === 0) return [];

  return [
    {
      notice: "x-removed",
      at: Math.max(...removed.map(({ at }) => at)),
      posts: removed.reduce((sum, { task }) => sum + removedPostsOf(task), 0),
    },
  ];
}

function accessNotice(
  signIns: NoticeRows[11],
  passkeys: NoticeRows[12],
  tokens: NoticeRows[13],
): ReadonlyArray<LibraryNotice> {
  const all = [...signIns, ...passkeys, ...tokens];

  if (all.length === 0) return [];

  return [
    {
      notice: "access",
      at: Math.max(...all.map(({ at }) => at)),
      signIns: signIns.length,
      passkeys: passkeys.map(({ name }) => name),
      tokens: tokens.map(({ name }) => name),
    },
  ];
}

export async function noticesOf(
  { config, secrets }: Readonly<NoticePorts>,
  rows: NoticeRows,
  services: ReadonlyArray<ServiceTrouble>,
  now: number,
): Promise<ReadonlyArray<LibraryNotice>> {
  const [work, runs, [xApi], [savedBot], [savedGithub], [chosen], [check], tasks, ...others] = rows;
  const [[bookmarks], [library], texts, signIns, passkeys, tokens, ...copies] = others;
  const [api, bot, github] = await Promise.all([
    xApiAuthOf(secrets, xApi?.sealed),
    openedGrokBot(secrets, savedBot),
    githubAuthOf(secrets, savedGithub),
  ]);
  const checkFailed = check?.state === "failed" && api.kind === "token";

  return [
    ...workNotice(work, config.startedAt, now),
    ...texts.map(({ id, title }) => ({ notice: "text-lost", id, title }) as const),
    ...copyNotices(copyStatusOf(config, copies, now), runs, library?.since ?? now, now),
    ...keyNotices({ api, bot, github, reader: chosen?.reader ?? "auto" }, services),
    ...(checkFailed ? [{ notice: "x-check", reason: check.reason } as const] : []),
    ...sortingNotices(tasks, runs, services),
    ...bookmarkNotice(bookmarks?.at ?? now, runs, now),
    ...removedNotice(runs),
    ...accessNotice(signIns, passkeys, tokens),
  ];
}

export async function dismissNotice(db: Database, { notice, at }: DismissNotice): Promise<void> {
  const task = seen(notice);

  await evenIfOvertaken(notedRun(db, task, sql`max(coalesce(${lastRunOf(task)}, 0), ${at})`));
}
