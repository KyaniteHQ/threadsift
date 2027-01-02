import type { SQLWrapper } from "drizzle-orm";

import type { FetchFailure, TextDoubt } from "../../../core/contract/fetch-results.ts";
import { collapsed } from "../../../core/contract/format.ts";
import type { Repository } from "../../../core/contract/item-detail-wire.ts";
import type { WaitReason } from "../../../core/contract/job-contract.ts";
import { MAX_ARTICLE_TITLE } from "../../../core/contract/limits.ts";
import {
  isGitHubLink,
  isInReadSection,
  isInRepository,
  isVideoLink,
} from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { pageLook } from "../../../core/contract/page-look.ts";
import { shortened } from "../../../core/contract/shortened.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import type { ArticleReading } from "../../../core/kernel/article.ts";
import { loggedFailureOf } from "../../../core/kernel/fetch-guard.ts";
import type { GuardOutcome, Page } from "../../../core/kernel/fetch-guard.ts";
import { PageReadTimeout } from "../../../core/kernel/page-read-timeout.ts";
import type { PageReader } from "../../../core/kernel/page-reader.ts";
import { PageUnreadable } from "../../../core/kernel/page-unreadable.ts";
import type { StoredThread } from "./stored-thread.ts";

export interface PageText extends Readonly<
  Pick<ArticleReading, "postText" | "postedAt" | "images">
> {
  readonly url: string;
}

export type Content =
  | ({ readonly kind: "article" } & PageText)
  | { readonly kind: "thread"; readonly thread: StoredThread }
  | {
      readonly kind: "github-repo";
      readonly repository: Repository;
      readonly readme: string | null;
    }
  | { readonly kind: "link" }
  | { readonly kind: "unread" };

export type CodeDoubt = Extract<TextDoubt, "no-text" | "too-large">;

type CodeForm = "file" | "gist";

export type CodeRead =
  | { readonly kind: "no-code" }
  | { readonly kind: "drawn"; readonly form: CodeForm }
  | {
      readonly kind: "code";
      readonly form: CodeForm;
      readonly text: string;
      readonly images: PageText["images"];
    }
  | { readonly kind: "failed"; readonly form: CodeForm; readonly doubt: CodeDoubt };

interface CodeReading {
  readonly form: CodeForm;
  readonly read: "whole" | "drawn" | CodeDoubt;
}

interface Found<Body extends Content = Content> {
  readonly title: string | null;
  readonly author: string | null;
  readonly community: string | null;
  readonly content: Body | null;
}

export type Concluded<Body extends Content = Content> = (
  | {
      readonly status: "ok";
      readonly found: Found<Body>;
      readonly doubt?: TextDoubt;
      readonly sent?: true;
      readonly code?: CodeReading;
    }
  | { readonly status: FetchFailure | "not-requested" }
) & { readonly note?: XReadNote };

export type Fetched =
  | Concluded
  | {
      readonly status: "waiting";
      readonly until: number;
      readonly limited: boolean;
      readonly wait: WaitReason;
      readonly readyWhen?: Readonly<SQLWrapper>;
    };

export const NOT_REQUESTED: Concluded = { status: "not-requested" };

const NOT_AN_ARTICLE: Content = { kind: "link" };

const TOO_LARGE_TO_READ: Content = { kind: "unread" };

const NO_BYLINE = { author: null, community: null } as const;

export const NOTHING_READ = { title: null, ...NO_BYLINE, content: { kind: "unread" } } as const;

const NAMELESS_VIDEO = /^(?:undefined )?- YouTube$/u;

const ORGANIZATION_DISCUSSION = /^\/orgs\/[^/]+\/discussions\/\d+\/?$/u;

function isDiscussion(url: string): boolean {
  return ORGANIZATION_DISCUSSION.test(new URL(url).pathname);
}

function isArticleAddress(url: string): boolean {
  return (
    !isVideoLink(url) &&
    (!isGitHubLink(url) || isInRepository(url) || isInReadSection(url) || isDiscussion(url))
  );
}

function isArticleCandidate(page: Readonly<Page>): boolean {
  return page.html && isArticleAddress(page.url);
}

function titled(
  title: string,
  found: Readonly<Omit<Found, "title">>,
  doubt?: TextDoubt,
): Concluded {
  if (title === "" || NAMELESS_VIDEO.test(title)) return { status: "no-title" };

  const concluded = { status: "ok", found: { title, ...found } } as const;

  return doubt === undefined ? concluded : { ...concluded, doubt };
}

function titleOnly(title: string, content: Content | null, doubt?: TextDoubt): Concluded {
  return titled(title, { ...NO_BYLINE, content }, doubt);
}

function articleDetails(
  { title, author, words, postText, postedAt, images }: Readonly<ArticleReading>,
  url: string,
): Concluded {
  const look = pageLook({ title, text: postText, words });

  switch (look) {
    case "wall":
      return { status: "ok", found: NOTHING_READ, doubt: look };
    case "no-text":
      return titleOnly(title, NOT_AN_ARTICLE, look);
    case "cut":
    case "article":
      return titled(
        title,
        {
          author,
          community: null,
          content: { kind: "article", postText, postedAt, images, url },
        },
        look === "cut" ? look : undefined,
      );
    default:
      return look satisfies never;
  }
}

export async function detailsOfSuppliedPage(
  pages: Readonly<PageReader>,
  page: SuppliedPage,
  url: string,
  deadline: AbortSignal,
): Promise<Concluded> {
  if (!isArticleAddress(url)) {
    return titleOnly(shortened(collapsed(page.title), MAX_ARTICLE_TITLE), NOT_AN_ARTICLE);
  }

  return articleDetails(await pages.page(page, deadline), url);
}

export async function detailsOfCode(
  pages: Readonly<PageReader>,
  { text, url }: Readonly<Page>,
  code: Readonly<Extract<CodeRead, { kind: "code" }>>,
  deadline: AbortSignal,
): Promise<Concluded> {
  const details = titleOnly(await pages.title(pages.readablePart(text), deadline), {
    kind: "article",
    postText: code.text,
    postedAt: null,
    images: code.images,
    url,
  });

  return details.status === "ok"
    ? { ...details, code: { form: code.form, read: "whole" } }
    : details;
}

export function withoutCode(
  details: Readonly<Concluded>,
  code: Readonly<Exclude<CodeRead, { kind: "code" }>>,
): Concluded {
  if (details.status !== "ok" || code.kind === "no-code") return details;

  const read = code.kind === "drawn" ? code.kind : code.doubt;

  return { ...details, code: { form: code.form, read } };
}

async function readWithinLimits(
  pages: Readonly<PageReader>,
  { text, url }: Readonly<Page>,
  deadline: AbortSignal,
): Promise<ArticleReading | null> {
  try {
    return await pages.article(text, url, deadline);
  } catch (error) {
    if (error instanceof PageUnreadable) return null;

    throw error;
  }
}

export async function detailsOfPage(
  pages: Readonly<PageReader>,
  page: Readonly<Page>,
  link: Readonly<Link>,
  deadline: AbortSignal,
): Promise<Concluded> {
  const html = pages.readablePart(page.text);

  if (link.kind !== "link") return titleOnly(await pages.title(html, deadline), null);

  if (!isArticleCandidate(page)) {
    return titleOnly(await pages.title(html, deadline), NOT_AN_ARTICLE);
  }

  const isWhole = !page.cut && html === page.text;
  const reading = isWhole ? await readWithinLimits(pages, page, deadline) : null;

  return reading === null
    ? titleOnly(await pages.title(html, deadline), TOO_LARGE_TO_READ, "too-large")
    : articleDetails(reading, page.url);
}

export async function readOrTimeOut(
  read: () => Promise<Concluded> | Concluded,
): Promise<Concluded> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof PageReadTimeout) {
      return { status: "timeout" };
    }

    if (error instanceof PageUnreadable) return { status: "unreadable" };

    throw error;
  }
}

export function fetchedOf(
  outcome: Readonly<GuardOutcome>,
  readPage: (page: Readonly<Page>) => Promise<Concluded> | Concluded,
  whenStopped: FetchFailure,
): Promise<Concluded> {
  if (outcome.kind !== "page") {
    return Promise.resolve({ status: loggedFailureOf(outcome, whenStopped) });
  }

  return readOrTimeOut(() => readPage(outcome));
}
