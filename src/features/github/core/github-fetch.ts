import { z } from "zod";

import type { FetchFailure } from "../../../core/contract/fetch-results.ts";
import { GITHUB_WAIT } from "../../../core/contract/job-contract.ts";
import { repositoryRef } from "../../../core/contract/repository-ref.ts";
import type { RepositoryRef } from "../../../core/contract/repository-ref.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import { loggedFailureOf } from "../../../core/kernel/fetch-guard.ts";
import type { GuardOutcome, Page } from "../../../core/kernel/fetch-guard.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { Fetched } from "../../source/core/details.ts";
import { apiPolicy, isNotFound, rejectsToken, requestApi } from "./github-api.ts";
import type { ApiOutcome, GithubRun, Waiting } from "./github-api.ts";
import { withCurrentCredential } from "./github-credential.ts";
import type { RateLimit } from "./github-rate-limit.ts";
import { withGithubLinks } from "./readme-links.ts";

const MARKDOWN_NAME = /\.(?:md|markdown)$/iu;
const NO_LICENSE = "NOASSERTION";
const README_ANSWER_BYTES = 768 * 1024;

const RepositoryAnswerSchema = z
  .object({
    name: z.string().min(1),
    owner: z.object({ login: z.string().min(1) }),
    full_name: z.string().min(1),
    description: z.string().nullable(),
    stargazers_count: WholeCount,
    language: z.string().nullable(),
    license: z.object({ spdx_id: z.string().nullable() }).nullable(),
    topics: z.array(z.string()).default([]),
    pushed_at: z.iso.datetime().nullable(),
    private: z.boolean().default(false),
  })
  .transform((answer) => {
    const spdx = answer.license?.spdx_id ?? null;

    return {
      owner: answer.owner.login,
      name: answer.name,
      title: answer.full_name,
      private: answer.private,
      repository: {
        description: answer.description,
        stars: answer.stargazers_count,
        language: answer.language,
        license: spdx === NO_LICENSE ? null : spdx,
        topics: answer.topics,
        pushedAt: answer.pushed_at === null ? null : Date.parse(answer.pushed_at),
      },
    };
  });

const ReadmeAnswerSchema = z.object({
  name: z.string(),
  path: z.string(),
  encoding: z.string(),
  content: z.string(),
});

type Readme =
  | { readonly kind: "text"; readonly text: string | null }
  | { readonly kind: "failed"; readonly status: FetchFailure }
  | Waiting;

const TOKEN_REJECTED = "github-token";

const WITHOUT_README: Readme = { kind: "text", text: null };

const UNREADABLE_README: Readme = { kind: "failed", status: "unreadable" };

function decodedBase64(content: string): string | null {
  try {
    return new TextDecoder().decode(Uint8Array.fromBase64(content));
  } catch {
    return null;
  }
}

function readmeOf(page: Readonly<Page>, repository: Readonly<RepositoryRef>): Readme {
  if (page.cut) return UNREADABLE_README;

  const answer = parsedJson(ReadmeAnswerSchema, page.text);

  if (answer === null) return UNREADABLE_README;

  if (answer.encoding !== "base64" || !MARKDOWN_NAME.test(answer.name)) return WITHOUT_README;

  const text = decodedBase64(answer.content);

  if (text === null) return UNREADABLE_README;

  return text.trim() === ""
    ? WITHOUT_README
    : { kind: "text", text: withGithubLinks(text, repository, answer.path) };
}

function failureOf(
  outcome: Exclude<GuardOutcome<RateLimit>, Page>,
  tokenSent: boolean,
): FetchFailure {
  return tokenSent && rejectsToken(outcome) ? TOKEN_REJECTED : loggedFailureOf(outcome);
}

function waitingFetched({ until, limited }: Readonly<Waiting>): Fetched {
  return { status: "waiting", until, limited, wait: GITHUB_WAIT };
}

export function pathOf({ owner, name }: Readonly<RepositoryRef>): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

function isSameName(one: Readonly<RepositoryRef>, other: Readonly<RepositoryRef>): boolean {
  return pathOf(one).toLowerCase() === pathOf(other).toLowerCase();
}

function readmeFrom(
  outcome: Readonly<ApiOutcome>,
  repository: Readonly<RepositoryRef>,
  tokenSent: boolean,
): Readme {
  if (outcome.kind === "page") return readmeOf(outcome, repository);

  if (outcome.kind === "waiting") return outcome;

  if (isNotFound(outcome)) return WITHOUT_README;

  return { kind: "failed", status: failureOf(outcome, tokenSent) };
}

async function fetchedWith(
  run: Readonly<GithubRun>,
  asked: Readonly<RepositoryRef>,
  deadline: AbortSignal,
): Promise<Fetched> {
  const { auth } = run;

  if (auth.kind === "unreadable") return { status: TOKEN_REJECTED };

  const tokenSent = auth.kind === "token";
  const policy = apiPolicy(tokenSent ? auth.token : null);

  const readmeRequest = (named: Readonly<RepositoryRef>) =>
    requestApi(
      run,
      `${pathOf(named)}/readme`,
      { ...policy, dataMaxBytes: README_ANSWER_BYTES },
      deadline,
    );

  const [outcome, readmeAsked] = await Promise.all([
    requestApi(run, pathOf(asked), policy, deadline),
    readmeRequest(asked),
  ]);

  if (outcome.kind === "waiting") return waitingFetched(outcome);

  if (outcome.kind !== "page") return { status: failureOf(outcome, tokenSent) };

  const answer = parsedJson(RepositoryAnswerSchema, outcome.text);

  if (answer === null) return { status: "unreadable" };

  if (answer.private) return { status: "status" };

  const isReadmeSettled = isSameName(asked, answer) || readmeAsked.kind === "waiting";
  const readmeAnswer = isReadmeSettled ? readmeAsked : await readmeRequest(answer);
  const readme = readmeFrom(readmeAnswer, answer, tokenSent);

  if (readme.kind === "waiting") return waitingFetched(readme);

  if (readme.kind === "failed") return { status: readme.status };

  return {
    status: "ok",
    found: {
      title: answer.title,
      author: answer.owner,
      community: null,
      content: { kind: "github-repo", repository: answer.repository, readme: readme.text },
    },
  };
}

export function fetchedOfRepository(
  ports: Readonly<Pick<Ports, "db" | "secrets" | "network">>,
  attempts: number,
  normalizedUrl: string,
  deadline: AbortSignal,
): Promise<Fetched> {
  return withCurrentCredential(ports, (auth) =>
    fetchedWith({ ports, attempts, auth }, repositoryRef(normalizedUrl), deadline),
  );
}
