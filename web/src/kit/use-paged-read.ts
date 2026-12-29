import { useCallback, useEffect, useRef, useState } from "react";

import type { More } from "../base/list-paging.ts";
import { useTicket } from "../base/use-ticket.ts";
import type { Ticket } from "../base/use-ticket.ts";

interface PagedPage {
  readonly next: string | null;
}

export type PagedReady<Page extends PagedPage> = Page & {
  readonly status: "ready";
  readonly more: More;
};

export type Paged<Page extends PagedPage> =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | PagedReady<Page>;

const LOADING = { status: "loading" } as const;

const FAILED = { status: "failed" } as const;

function readyFrom<Page extends PagedPage>(page: Readonly<Page>): PagedReady<Page> {
  return { ...page, status: "ready", more: "idle" };
}

export interface PagedReads<Page, Added> {
  readonly first: (signal: AbortSignal) => Promise<Page>;
  readonly after: (cursor: string, signal: AbortSignal) => Promise<Added>;
}

type Joined<Page, Added> = (shown: Readonly<Page>, added: Readonly<Added>) => Page;

type Write<Page extends PagedPage> = (change: (now: Paged<Page>) => Paged<Page>) => void;

function usePaged<Page extends PagedPage>() {
  const [state, setState] = useState<Paged<Page>>(LOADING);
  const latest = useRef<Paged<Page>>(LOADING);

  const write = useCallback((change: (now: Paged<Page>) => Paged<Page>) => {
    latest.current = change(latest.current);
    setState(latest.current);
  }, []);

  return { state, latest, write };
}

async function attempt<Page>(read: () => Promise<Page>): Promise<Page | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

function appended<Page extends PagedPage, Added>(
  now: Paged<Page>,
  page: Readonly<Added> | null,
  joined: Joined<Page, Added>,
): Paged<Page> {
  if (now.status !== "ready") return now;

  return page === null ? { ...now, more: "failed" } : readyFrom(joined(now, page));
}

interface NextRead<Page extends PagedPage, Added> {
  readonly after: PagedReads<Page, Added>["after"];
  readonly cursor: string;
  readonly signal: AbortSignal;
  readonly joined: Joined<Page, Added>;
  readonly write: Write<Page>;
}

async function appendNext<Page extends PagedPage, Added>({
  after,
  cursor,
  signal,
  joined,
  write,
}: NextRead<Page, Added>): Promise<void> {
  const page = await attempt(() => after(cursor, signal));

  if (!signal.aborted) write((now) => appended(now, page, joined));
}

async function firstRead<Page extends PagedPage>(
  read: PagedReads<Page, unknown>["first"],
  ticket: Ticket,
  write: Write<Page>,
): Promise<void> {
  const signal = ticket.take();
  const page = await attempt(() => read(signal));

  if (!signal.aborted) write(() => (page === null ? FAILED : readyFrom(page)));
}

function useFirstRead<Page extends PagedPage>(
  read: PagedReads<Page, unknown>["first"],
  ticket: Ticket,
  write: Write<Page>,
) {
  useEffect(() => {
    void firstRead(read, ticket, write);
  }, [read, write, ticket]);

  return useCallback(() => {
    write(() => LOADING);
    void firstRead(read, ticket, write);
  }, [read, write, ticket]);
}

export function usePagedRead<Page extends PagedPage, Added>(
  reads: PagedReads<Page, Added>,
  joined: Joined<Page, Added>,
) {
  const { state, latest, write } = usePaged<Page>();
  const ticket = useTicket();

  const retry = useFirstRead(reads.first, ticket, write);

  const loadMore = useCallback((): boolean => {
    const current = latest.current;

    if (current.status !== "ready" || current.next === null || current.more === "loading") {
      return false;
    }

    const signal = ticket.take();
    write(() => ({ ...current, more: "loading" }));
    void appendNext({ after: reads.after, cursor: current.next, signal, joined, write });

    return true;
  }, [joined, latest, reads, ticket, write]);

  return { state, retry, loadMore };
}
