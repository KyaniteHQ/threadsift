# AGENTS.md

This repo holds Threadsift, a reading library: paste a link, an agent keeps the useful parts and grows a small wiki of the library, read everything on one page. v1 is not released. The app runs on two install targets, a container and Cloudflare.

## Before accepting work

Read [State machines](docs/agents/state-machines.md) before choosing a task. Only compliance work may proceed until its repository-wide exit condition holds. Apply its discovery, approval and proof requirements to every lifecycle change.

## Domain language: read before naming anything

@GLOSSARY.md

Use these exact terms in code, docs and issues.

## Where things live

The docs hold only what the code, the tests, the config and `git log` cannot show: reasons, measurements, vendor behaviour, owner policy, hazards and gaps. Read the code for what the app does.

| Need | Read |
|---|---|
| Why a choice was made, and the measurements behind it | `docs/architecture/decisions-and-evidence.md`, then the doc under `docs/architecture/` named after the area |
| What is not built or not verified yet | `docs/architecture/open-items-and-unverified-claims.md` |
| Before writing or changing code, config or scripts: official docs first, module design, no comments, state and deadlines, the finish checks and the review | `docs/agents/changing-code.md`; the `implementer` agent (`.claude/agents/implementer.md`) runs it |
| Before writing any text a user reads in the product | `docs/agents/changing-code.md`, Interface text |
| Before writing or changing a doc, the README, a commit message or a PR body | `docs/agents/changing-code.md`, Docs, commit messages and PR bodies |
| Before reviewing a change | `docs/agents/changing-code.md`, Review |
| Before writing, changing or deleting a test, and before a layout shift sweep (the owner asks for each run) | `docs/testing.md` |
| Before changing a workflow, the gate, the live deploy or the live check | `docs/architecture/ci-releases-and-rollback.md` |
| Which Instance an address is, where it runs, and which build it runs | `docs/private/instances.md` (main checkout only), then `docs/architecture/ci-releases-and-rollback.md`, Which build an Instance runs |
| Where a new module goes, and when a port may exist | `docs/architecture/repository-layout.md`, `docs/architecture/one-codebase-two-install-targets.md` |
| Topic pages, the Index, Related Items, the Log, the weekly Proposals and Pins | `docs/wiki.md` |
| Before making the README screenshots again | `docs/architecture/development-environment.md`, README screenshots |
| Before screen work: who the product is for, then the look, the components and the do's and don'ts every screen follows | `PRODUCT.md`, then `DESIGN.md` |
| Any colour, size, spacing, font or setting value | `design/system/tokens.css`, the one source for every value; `LOOK_SETTINGS` in `src/core/contract/look-contract.ts` owns each setting's option ids, default and where it is kept; `design/system/settings-table.ts` owns its label, attribute and Look flag |
| How a screen behaves (reader bar fitting, comment folds, reading place, settings panel) | `design/prototype/`, served as its `README.md` (Viewing) shows |

## Testing

`docs/testing.md` overrides broader testing instructions for this repo.

## Checks when a turn ends

When you end a turn, a Stop hook runs `pnpm run check` in each checkout of this repository that the session worked in and that has changes since its merge base with `main` (committed, uncommitted, untracked or deleted files), unless the same checkout contents already passed in this session. A checkout counts when the session runs in it, or when the session's own Edit or Write paths, a leading `cd` or a `git -C` name it.

- A failed check keeps the turn going with the check's output, for up to three stops in a row.
- The hook lets you stop with a notice, and records no pass, when nothing changed since the failure, when its 55 s limit runs out, or when a required program is missing: the devenv shell, an executable in `node_modules`, or the pinned pnpm in Corepack's cache (`pnpm install --frozen-lockfile` brings them back). So a finished turn does not prove the checks passed. An incomplete or out-of-date installation can still fail the check.
- On a patch version, `check:versions` reads the release tags from `origin` and may fetch a missing baseline commit. A remote error counts as a failed check; when the lookup uses up the time limit, the hook lets you stop with a notice.
- The hook runs no tests and replaces neither the commit hook, the push hook nor the `ci:gate` task, so the [Finish steps](docs/agents/changing-code.md#finish) still apply.

## Issues

Future work is the ordered list in [the roadmap](roadmap.md). An issue on `kyanitehq/threadsift` (use `gh`) exists only for a roadmap item the owner gave one, and for Renovate's Dependency Dashboard (#5). The `ready-for-agent` label marks an issue an agent can pick up as written.

## Spending

Workers AI bills the owner's Cloudflare account by use. A test, a smoke check, a workflow (the live check included), the gate and a comparison run never call it; in a comparison run ([Compare Providers](docs/testing.md#compare-providers)) leave `CLOUDFLARE_WORKERS_AI_TOKEN` unset, so its Workers AI row records `workers-ai-credentials-missing`. A proof run by hand on a scratch Worker Instance, outside every workflow, may call it after it reads the account's Neurons used that UTC day, and only while the day's use stays within the 10,000 Neurons that Cloudflare includes at no charge ([Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)). Never save it as the Provider of the owner's own Instance.

The X API bills the owner's X developer account by use. A test, a smoke or live check, the gate and a comparison run never call it. A run by hand may call it for the `x-api:probe` task ([CI, releases and rollback](docs/architecture/ci-releases-and-rollback.md#x-api-probe)) or for a read, a post or a delete that a check needs. Before such a run starts, it states its cap, and its worst-case cost must fit what is left of the X API limit for the whole list in [the roadmap](roadmap.md) ("What waits for the owner's yes").

## Data and private values

The prototype's `data.json` and `img/` are the owner's real saves: other people's posts, comments and images. They stay gitignored, and so does any other fetched content. Hostnames, account names and server details live in the gitignored `docs/private/`; public docs say "the owner's home server" and "a separate Reddit account". The folder exists only in the main checkout on the owner's development machine, never in a worktree or on another machine. On the development machine, read and save it by its path in the main checkout. From any other machine, reach that path over SSH, with the development machine's SSH name from your own host notes, because this repository does not hold it.

## Grok Bot

Before you design anything that touches the Grok Bot (the Threadsift bot, its skill or routines, the Instance routes it calls, or the Grok Bot Provider), read `docs/private/grok-bot/NOTES.md`. Read and save in that folder as Data and private values, above, says. Ask the owner's primary Bot (xAI's name for the main Grok Bot of an account, the one the owner talks to) only what the notes do not already answer as verified. Save the questions and answers in that folder, and give each answer a status in `NOTES.md`: verified by xAI's Grok Bot docs (https://docs.x.ai/grok-bot/overview), verified by a run, stated by the Bot only, refuted, or open. Rely only on a verified answer, because the docs leave much of a Bot's behaviour out, and the Bot answers from its own tool descriptions, which runs have contradicted.

On any of the owner's machines a session reaches the Bot through the Grok Bot app, with `box-browser --app <account> <agent-browser command>`; `NOTES.md`, "Reaching the primary Bot", names the account. A run that adds or changes anything on the owner's Bot, such as a skill or a routine, waits for the owner's yes. It records each setting it changes before the run, puts it back after, and checks that it is back, and it deletes what it added.
