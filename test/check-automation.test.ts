import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { commandProblems } from "../tools/command-rules.ts";
import { buildContextProblems, devenvProblems, typeScopeProblems } from "../tools/setup-rules.ts";
import { automationOf } from "../tools/workflow-files.ts";
import { workflowProblems } from "../tools/workflow-rules.ts";

const CACHING_ACTION = `
inputs:
  cache:
    default: "true"
runs:
  steps:
    - uses: actions/cache@v6
      if: inputs.cache == 'true'
      with:
        path: ~/.cache/tool
`;

function workflow(jobs: string, head = "on: workflow_dispatch"): ReadonlyArray<string> {
  return workflowProblems(
    automationOf(
      [
        { path: ".github/actions/setup/action.yml", text: CACHING_ACTION },
        {
          path: ".github/workflows/w.yml",
          text: `${head}\n${head.includes("permissions:") ? "" : "permissions: {}"}\njobs:\n${jobs}`,
        },
      ],
      new Map([
        ["package.json", '{ "scripts": { "scan": "node tools/read.ts" } }'],
        ["playwright.config.ts", 'const key = z.enum(["a"]).parse(process.env["SCAN_KEY"]);'],
        ["tools/plain.sh", 'set -u\nsend "$SCAN_KEY"'],
        ["tools/outer.sh", "tools/plain.sh now"],
        ["tools/whole.sh", 'SCAN_KEY=1\nsend "$SCAN_KEY" "${SCAN_NOTE:-none}" \'$SCAN_OTHER\''],
        ["tools/digest.sh", 'skopeo inspect "docker://$1"'],
        ["tools/push.sh", 'podman push "a.example/own:$1"'],
        [
          "tools/safe.sh",
          '[[ -z $(tools/digest.sh "a.example/own:$1") ]]\npodman push "a.example/own:$1"',
        ],
        ["tools/out.ts", 'call("gh", ["release", "create", tag]);'],
        ["tools/scan.sh", 'echo "${SCAN_KEY:?}"'],
        ["tools/keys.ts", "print(SCAN_KEY)"],
        ["tools/ask.sh", 'if [[ -z "${SCAN_KEY:-}" ]]; then\n  exit 1\nfi'],
        [
          "tools/read.ts",
          'const key = process.env["SCAN_KEY"];\nif (key === undefined) throw new Error("no");',
        ],
        ["tools/soft.ts", 'const key = process.env["SCAN_KEY"] ?? "none";'],
        ["tools/store.ts", 'import { access } from "./lib/access.ts";'],
        [
          "tools/lib/access.ts",
          'const NAMES = { key: "SCAN_KEY", other: "SCAN_NOTE" };\nconst COMMANDS = ["send"] as const;\nconst EnvSchema = z.object({\n  [NAMES.key]: z.string(),\n  [NAMES.other]: z.string().optional(),\n});\nEnvSchema.parse(process.env);',
        ],
      ]),
    ),
  );
}

const steps = (...each: ReadonlyArray<string>): string =>
  job(`steps:\n${each.map((step) => `  - ${step.replaceAll("\n", "\n    ")}`).join("\n")}`);

const job = (body: string, name = "one"): string =>
  `  ${name}:\n    timeout-minutes: 5\n    permissions: {}\n${body.replaceAll(/^/gmu, "    ")}\n`;

const CHECKOUT = "  - uses: actions/checkout@v7\n    with:\n      persist-credentials: false";
const PUSH = "on: push";
const READS = "on: workflow_dispatch\npermissions:\n  contents: read";
const TAGS = 'on:\n  push:\n    tags: ["v*"]';
const BOTH = "on: [push, pull_request]";
const SECRET = "env:\n  KEY: ${{ secrets.STORE_KEY }}\n";
const GATE = job(
  "needs: [one]\nif: always()\nsteps:\n  - run: echo '${{ toJSON(needs) }}'",
  "gate",
);

const grouped = (text: string) => workflow(job("steps: []"), `${PUSH}\nconcurrency:\n${text}`);

const contextProblems = (
  containerfile: string,
  dockerignore = "docs",
  gitignore = "notes/private/",
) =>
  buildContextProblems(containerfile, [{ path: ".gitignore", text: gitignore }], dockerignore)
    .length;

const devenv = (after: string, stages: string) => `
  git-hooks.hooks = {
    spelling = {
      entry = "spell";
      stages = [ "${stages}" ];
    };
  };

  tasks = {
    "ci:install" = {
      exec = "pnpm install";
    };
    "web:build" = {
      after = [ "ci:install" ];
      exec = "pnpm run build:web";
    };
    "bench:run" = {
      after = [ "${after}" ];
      exec = "node tools/bench.ts";
    };
  };
}`;

describe("the workflow rules", () => {
  it.each<[RegExp, bad: string, good: string, head?: string]>([
    [
      /no timeout-minutes/u,
      "  one:\n    permissions: {}\n    steps: []",
      "  one:\n    uses: ./.github/workflows/x.yml",
    ],
    [
      /inherits one/u,
      "  one:\n    timeout-minutes: 1\n    steps:\n      - run: echo ok",
      "  one:\n    timeout-minutes: 1\n    steps:\n      - run: gh release list",
      READS,
    ],
    [
      /reads a secret and also runs for a pull request/u,
      job(`${SECRET}steps: []`),
      job(`${SECRET}environment: live\nsteps: []`),
      BOTH,
    ],
    [
      /restores the cache of ~\/\.cache\/tool/u,
      job("steps:\n  - uses: ./.github/actions/setup\n  - run: gh issue list").replace(
        "permissions: {}",
        "permissions:\n      issues: write",
      ),
      job(`${SECRET}steps:\n  - uses: ./.github/actions/setup\n    with:\n      cache: "false"`),
    ],
    [
      /opens a pull request with the workflow token/u,
      job("steps:\n  - run: gh pr create --fill"),
      job("steps:\n  - run: gh pr create --fill && gh api -X POST runs/1/approve"),
    ],
    [
      /job two is not among the needs of gate/u,
      job("steps: []") + GATE + job("steps: []", "two"),
      job("steps: []") + GATE + job("needs: gate\nsteps: []", "two"),
    ],
    [
      /uses a secret for every tag/u,
      job("steps:\n  - run: upload\n    env:\n      KEY: ${{ secrets.STORE_KEY }}"),
      job(
        "steps:\n  - run: upload\n    if: steps.newest.outputs.mine == 'true'\n    env:\n      KEY: ${{ secrets.STORE_KEY }}",
      ),
      TAGS,
    ],
    [
      /runs podman push without looking up/u,
      job('steps:\n  - run: podman push "a.example/own:1.2.3"'),
      job(
        'steps:\n  - run: skopeo inspect "docker://a.example/own:1.2.3" || podman push "a.example/own:1.2.3"',
      ),
    ],
    [
      /runs the live check/u,
      job("steps:\n  - run: devenv tasks run live:worker"),
      job("steps:\n  - run: devenv tasks run smoke:worker"),
      PUSH,
    ],
    [
      /runs tools\/scan\.sh, which needs SCAN_KEY/u,
      job("steps:\n  - run: tools/scan.sh"),
      job('steps:\n  - run: node tools/keys.ts >> "$GITHUB_ENV"\n  - run: tools/scan.sh'),
    ],
  ])("refuses %s", (message, bad, good, head) => {
    const found = workflow(bad, head);

    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0] ?? "", message);
    assert.deepEqual(workflow(good, head), []);
  });

  it.each<[RegExp, bad: string, head?: string]>([
    [/below 360/u, "  one:\n    timeout-minutes: 360\n    permissions: {}\n    steps: []"],
    [
      /reads a secret and also runs/u,
      job(
        `${SECRET}if: github.event_name == 'push' || github.event_name == 'pull_request'\nsteps: []`,
      ),
      BOTH,
    ],
    [
      /reads a secret and also runs/u,
      job("uses: ./.github/workflows/x.yml\nsecrets: inherit"),
      BOTH,
    ],
    [/reads a secret and also runs/u, job('steps:\n  - run: echo "${{ toJSON(secrets) }}"'), BOTH],
    [
      /restores the cache of pnpm/u,
      job(`${SECRET}steps:\n  - uses: actions/setup-node@v6\n    with:\n      cache: pnpm`),
    ],
    [
      /opens a pull request with the workflow token/u,
      job("steps:\n  - uses: peter-evans/create-pull-request@v8"),
    ],
    [
      /gives a secret to all its steps for every tag/u,
      job(`${SECRET}steps:\n  - run: upload`),
      TAGS,
    ],
    [
      /runs the live check/u,
      job("steps:\n  - run: SCAN_KEY=a playwright test --project live"),
      PUSH,
    ],
    [
      /opens a pull request with the workflow token/u,
      job(
        "steps:\n  - uses: actions/github-script@v8\n    with:\n      script: github.rest.pulls.create({})",
      ),
    ],
    [
      /without looking up/u,
      job(
        "steps:\n  - uses: docker/build-push-action@v7\n    with:\n      push: true\n      tags: a/b:1",
      ),
    ],
    [
      /without looking up/u,
      job('steps:\n  - run: docker buildx build --push --tag "a.example/own:1" .'),
    ],
    [
      /runs gh release create without looking up/u,
      steps("run: skopeo inspect docker://a.example/base:1", "run: gh release create v1"),
    ],
    [
      /runs podman push without looking up/u,
      steps("run: skopeo inspect docker://a.example/base:1", "run: podman push a.example/own:1"),
    ],
    [
      /runs gh release create without looking up/u,
      steps("run: gh release view v1", "run: gh release create v2"),
    ],
    [
      /runs skopeo copy without looking up/u,
      steps("run: skopeo copy docker://a.example/base:1 docker://a.example/own:1"),
    ],
    [
      /restores the cache of ~\/\.cache\/tool/u,
      job(`${SECRET}steps:\n  - uses: ./.github/actions/setup\n    with:\n      cache: "TRUE"`),
    ],
    [
      /restores the cache of actions\/setup-go@v6/u,
      job(`${SECRET}steps:\n  - uses: actions/setup-go@v6`),
    ],
    [
      /job two is not among the needs of gate/u,
      job("steps: []") + GATE + job("continue-on-error: false\nsteps: []", "two"),
    ],
    [
      /runs tools\/scan\.sh, which needs SCAN_KEY/u,
      steps("run: tools/scan.sh\nenv:\n  SCAN_KEY: x", "run: tools/scan.sh"),
    ],
    [/needs SCAN_KEY/u, steps("run: tools/scan.sh\nenv:\n  OTHER: SCAN_KEY")],
    [
      /needs SCAN_KEY/u,
      steps('run: |\n  SCAN_KEY=1\n  echo "OTHER=1" >> "$GITHUB_ENV"', "run: tools/scan.sh"),
    ],
    [/plain\.sh, which needs SCAN_KEY/u, steps("run: tools/plain.sh")],
    [/outer\.sh, which needs SCAN_KEY/u, steps("run: tools/outer.sh")],
    [/read\.ts, which needs SCAN_KEY/u, steps("run: pnpm run scan")],
    [
      /playwright\.config\.ts, which needs SCAN_KEY/u,
      steps("run: pnpm exec playwright test --grep @smoke"),
    ],
    [/this step, which needs SCAN_KEY/u, steps('run: send "$SCAN_KEY"')],
    [/without looking up/u, steps('run: tools/push.sh "$GITHUB_REF_NAME"')],
    [/runs gh release create without looking up/u, steps("run: node tools/out.ts")],
    [
      /runs skopeo copy without looking up/u,
      steps(
        "run: tools/digest.sh a.example/own:nightly-1",
        'run: skopeo copy docker://a.example/own:main "docker://a.example/own:$(date -u +%F)"',
      ),
    ],
    [
      /asks for one; declare permissions: \{\}/u,
      job("steps:\n  - run: date").replace("permissions: {}", "permissions:\n      issues: write"),
    ],
    [
      /holds a token that can write, and no step/u,
      job(`steps:\n${CHECKOUT}\n  - run: tools/whole.sh`).replace("permissions: {}", "env: {}"),
      "on: workflow_dispatch\npermissions: write-all",
    ],
    [
      /is given GH_TOKEN, which holds the workflow token/u,
      job("steps:\n  - run: tools/whole.sh\n    env:\n      GH_TOKEN: ${{ github.token }}"),
    ],
    [
      /gives its steps READER, which holds the workflow token/u,
      job("env:\n  READER: ${{ secrets.GITHUB_TOKEN }}\nsteps:\n  - run: tools/whole.sh"),
    ],
    [
      /leaves the workflow token in \.git\/config/u,
      job(`steps:\n${CHECKOUT.split("\n", 1).join("")}\n  - run: tools/whole.sh`),
      READS,
    ],
    [
      /needs two and never reads its result/u,
      job("steps: []") +
        job("steps: []", "two") +
        job(
          "needs: [one, two]\nif: always()\nsteps:\n  - run: jq -e '.one.result == \"success\"' <<<'${{ toJSON(needs) }}'",
          "gate",
        ),
    ],
    [/tools\/ask\.sh, which needs SCAN_KEY/u, steps("run: tools/ask.sh")],
    [/tools\/read\.ts, which needs SCAN_KEY/u, steps("run: node tools/read.ts")],
    [/tools\/store\.ts, which needs SCAN_KEY, and/u, steps("run: node tools/store.ts send v1")],
    [
      /GitHub drops the waiting run/u,
      job("concurrency:\n  group: deploy\n  cancel-in-progress: false\nsteps: []"),
      PUSH,
    ],
  ])("refuses %s in another form", (message, bad, head) => {
    const found = workflow(bad, head);

    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0] ?? "", message);
  });

  it.each<[string, good: string, head?: string]>([
    [
      "a cache turned off in capitals",
      job(`${SECRET}steps:\n  - uses: ./.github/actions/setup\n    with:\n      cache: "FALSE"`),
    ],
    [
      "a job outside the gate that may fail",
      job("steps: []") + GATE + job("continue-on-error: true\nsteps: []", "two"),
    ],
    [
      "a lookup of the same image under another spelling",
      steps(
        'run: skopeo inspect "docker://$IMAGE:1"',
        'run: |\n  ref=${{ env.IMAGE }}:1\n  podman push x "$ref"',
      ),
      "on: workflow_dispatch\nenv:\n  IMAGE: a.example/own",
    ],
    [
      "a lookup of the same release",
      steps('run: gh release view "$TAG"\nenv:\n  TAG: v1', "run: gh release create v1"),
    ],
    [
      "a build that pushes nothing",
      steps("uses: docker/build-push-action@v7\nwith:\n  load: true\n  tags: a/b:1"),
    ],
    [
      "a variable of the workflow",
      steps("run: tools/scan.sh"),
      "on: workflow_dispatch\nenv:\n  SCAN_KEY: x",
    ],
    ["a variable before the command", steps("run: SCAN_KEY=1 tools/scan.sh")],
    [
      "a variable that an earlier step leaves",
      steps('run: echo "SCAN_KEY=1" >> "$GITHUB_ENV"', "run: tools/scan.sh"),
    ],
    ["a script that sets its variables", steps("run: tools/whole.sh")],
    [
      "a config that gets its variable",
      steps("run: pnpm exec playwright test\nenv:\n  SCAN_KEY: a"),
    ],
    ["a script that looks up the tag it pushes", steps("run: tools/safe.sh 1.2.3")],
    ["a tag that moves with every push", steps("run: podman push a.example/own:edge")],
    ["a workflow without a token", "  one:\n    timeout-minutes: 1\n    steps:\n      - run: date"],
    [
      "a token that the step hands to curl",
      steps(
        'run: |\n  curl -H "Authorization: Bearer $READER" https://api.x.example\nenv:\n  READER: ${{ github.token }}',
      ),
    ],
    [
      "a checkout that pushes",
      job(
        'steps:\n  - uses: actions/checkout@v7\n  - run: git push origin "HEAD:refs/heads/archive/$GITHUB_REF_NAME"',
      ).replace("permissions: {}", "permissions:\n      contents: write"),
      TAGS,
    ],
    ["a variable with a fallback", steps("run: node tools/soft.ts")],
    ["a command that reads no variable", steps("run: node tools/store.ts list")],
  ])("allows %s", (_name, good, head) => {
    assert.deepEqual(workflow(good, head), []);
  });

  it("refuses a group that two pushes share, unless every run waits", () => {
    assert.match(grouped("  group: publish").join("\n"), /GitHub drops the waiting run/u);
    assert.deepEqual(grouped("  group: publish\n  queue: max"), []);
    assert.deepEqual(grouped("  group: publish-${{ github.sha }}"), []);
  });
});

describe("the command rules", () => {
  it.each<[RegExp, path: string, bad: string, good: string]>([
    [
      /pnpm does not read/u,
      ".github/workflows/w.yml",
      "npm_config_frozen_lockfile: true",
      "pnpm_config_frozen_lockfile: true",
    ],
    [
      /is in its conclusion/u,
      "tools/a.sh",
      '[[ $status == "failure" ]]',
      'jq \'.status == "completed" and .conclusion == "failure"\'',
    ],
    [
      /pinned hash/u,
      "Containerfile",
      "RUN curl -fsSL https://x.example/i.sh | sh",
      'RUN npm pack tool@1 && echo "$HASH  tool-1.tgz" | sha512sum --check && npm install --global tool-1.tgz',
    ],
    [
      /into a shallow one/u,
      "tools/a.sh",
      'git -C "$root" fetch --depth 5 origin main',
      "git fetch origin main",
    ],
    [/Bash 3\.2/u, "tools/a.sh", "[[ $x =~ ^v(a|b)$ ]]", "[[ $x =~ $pattern ]]"],
    [
      /temporary file/u,
      "tools/a.sh",
      'work=$(mktemp -d)\nrm -r "$work"',
      'work=$(mktemp -d)\nclean() {\n  rm -r "$work"\n}\ntrap clean EXIT',
    ],
    [
      /at most 128 KiB/u,
      "tools/a.sh",
      'event=$(cat)\njq --arg event "$event" .',
      'event=$(cat)\njq . <<<"$event"',
    ],
    [
      /before the build/u,
      "tools/a.ts",
      'run(["d1", "migrations", "apply", name]);',
      'run(["run", "build"]);\nrun(["d1", "migrations", "apply", name]);',
    ],
    [/still asks the registry/u, "tools/a.sh", "COREPACK_ENABLE_NETWORK=0 pnpm -v", "pnpm -v"],
    [
      /outside model/u,
      "tools/a.sh",
      'claude --model x -p "$prompt"',
      'at=$(mktemp -d)\ntrap \'rm -r "$at"\' EXIT\ngit ls-files -z | copy "$at"\ncd "$at"\nclaude -p "$prompt"',
    ],
    [
      /shares this image name/u,
      "devenv.nix",
      "podman build --tag localhost/threadsift:bench .",
      "podman build --tag localhost/threadsift:bench-$slot .",
    ],
    [
      /another process can take this port/u,
      "tools/a.sh",
      'port=$(python3 -c "s.bind((host, 0)); print(s.getsockname()[1])")',
      'node server.ts --port 0 --info "$info"',
    ],
    [
      /unreachable remote/u,
      "tools/a.sh",
      'git ls-remote --tags origin "$tag" 2>/dev/null | grep -q .',
      'refs=$(git ls-remote --tags origin "$tag" 2>/dev/null) || status=$?',
    ],
    [
      /preview address/u,
      "wrangler.staging.jsonc",
      '{ "workers_dev": true }',
      '{ "workers_dev": true, "preview_urls": false }',
    ],
    [/bills the owner/u, "tools/a.ts", "env: { DB: db, AI: bindings.ai() }", "env: { DB: db }"],
  ])("refuses %s", (message, path, bad, good) => {
    const found = commandProblems([{ path, text: bad }]);

    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0] ?? "", message);
    assert.deepEqual(commandProblems([{ path, text: good }]), []);
  });

  it.each<[RegExp, path: string, bad: string]>([
    [/shares this image name/u, "tools/a.sh", "podman build -t threadsift ."],
    [/unreachable remote/u, ".github/workflows/w.yml", "run: open=$(gh pr list --head x || true)"],
    [/unreachable remote/u, "tools/a.sh", 'refs=$(git ls-remote origin 2>/dev/null) || refs=""'],
    [
      /preview address/u,
      "bot/relay/wrangler.toml",
      'name = "relay"\ncompatibility_date = "2026-01-01"',
    ],
    [/preview address/u, "tools/a/cloudflare.config.ts", "worker: { previewUrls: isLive }"],
    [
      /before the build/u,
      "package.json",
      '"build": "cf build",\n"deploy": "cf d1 migrations apply live && cf deploy --force"',
    ],
    [
      /before the build/u,
      ".github/workflows/w.yml",
      "jobs:\n  one:\n    steps:\n      - run: cf build\n  two:\n    steps:\n      - run: cf d1 migrations apply live",
    ],
    [
      /before the build/u,
      "devenv.nix",
      '    "live:build" = {\n      exec = "cf build";\n    };\n    "live:deploy" = {\n      exec = "cf d1 migrations apply live && cf deploy";\n    };',
    ],
    [
      /outside model/u,
      "tools/a.sh",
      'at=$(mktemp -d)\ntrap \'rm -r "$at"\' EXIT\ncp -r . "$at"\ncd "$at"\ngrok -p "$prompt"',
    ],
    [
      /outside model/u,
      "tools/a.sh",
      'at=$(mktemp -d)\ntrap \'rm -r "$at"\' EXIT\ngit diff > "$at/d"\nclaude -p "Read $at/d"',
    ],
    [/pnpm does not read/u, "tools/a.sh", "npm_config_store_dir=$store pnpm install"],
    [/shares this image name/u, "tools/a.ts", 'run("podman", ["run", "--name", "threadsift-db"]);'],
    [/pinned hash/u, "tools/a.sh", "npm pack tool@1\nnpm install --global tool-1.tgz"],
    [/pinned hash/u, "tools/a.sh", "npm install --global ./made/tool-1.tgz"],
    [
      /pinned hash/u,
      "tools/a.sh",
      'curl -fsSLo a.tgz https://x.example/a.tgz\ncurl -fsSLo b.tgz https://x.example/b.tgz\necho "$HASH  a.tgz" | sha256sum -c\ntar -xf a.tgz\ntar -xf b.tgz',
    ],
    [
      /pinned hash/u,
      "tools/a.sh",
      'curl -fsSLo a.tgz https://x.example/a.tgz\ntar -xf a.tgz\necho "$HASH  a.tgz" | sha256sum -c',
    ],
    [
      /pinned hash/u,
      "tools/a.sh",
      "curl -fsSLO https://x.example/a.tgz\ncurl -fsSLO https://x.example/SUMS\nsha256sum -c SUMS\ntar -xf a.tgz",
    ],
    [
      /pinned hash/u,
      "tools/a.sh",
      "curl -fsSL https://x.example/tool -o /usr/bin/tool\nchmod +x /usr/bin/tool",
    ],
    [/pinned hash/u, "tools/a.ts", 'await fetch("https://x.example/releases/download/1/tool");'],
    [/is in its conclusion/u, "tools/a.sh", '[ "$status" = "success" ]'],
    [/unreachable remote/u, "tools/a.sh", "gh release view v1 &> /dev/null || create"],
    [/unreachable remote/u, "tools/a.sh", "git \\\n  ls-remote origin main 2>/dev/null"],
    [
      /preview address/u,
      "wrangler.jsonc",
      '{ "workers_dev": true, "preview_urls": false, "env": { "b": { "workers_dev": true } } }',
    ],
    [/bills the owner/u, "tools/a.ts", 'const config = { ai: {\n  binding: "AI" } };'],
    [/is in its conclusion/u, "tools/a.ts", 'if (run.status === "failure") stop();'],
    [/pinned hash/u, ".github/workflows/w.yml", "- uses: actions/checkout@v7"],
    [/pinned hash/u, "Containerfile", "FROM node:26-slim AS build"],
    [/pinned hash/u, "tools/a.sh", 'bash -c "$(curl -fsSL https://x.example/i)"'],
    [
      /pinned hash/u,
      "tools/a.sh",
      "curl -fsSLo tool.tgz https://x.example/tool.tgz\ntar -xf tool.tgz",
    ],
    [/into a shallow one/u, "tools/a.ts", 'git("fetch", "--depth", "1", "origin", tag);'],
    [/Bash 3\.2/u, "tools/a.sh", "declare -A seen"],
    [/Bash 3\.2/u, ".agents/setup", "#!/usr/bin/env bash\nname=${name,,}"],
    [/temporary file/u, "tools/a.sh", 'other=1\nlocal work="$(mktemp)"\ntrap \'rm "$other"\' EXIT'],
    [
      /at most 128 KiB/u,
      "tools/a.sh",
      'read_it() {\n  local text=$(</dev/stdin)\n  jq --arg text "${text}" .\n}',
    ],
    [/at most 128 KiB/u, "tools/a.sh", 'event=$(cat)\npath=$(node -e "$read" "$event")'],
    [/before the build/u, "tools/a.sh", "wrangler d1 migrations apply db --remote\npnpm run build"],
    [
      /before the build/u,
      "tools/a.ts",
      'say("no --dry-run here");\nrun([...CLI, "d1", "migrations", "apply", name, "--remote"]);\nrun(["run", "build"]);',
    ],
    [/outside model/u, "tools/a.ts", 'spawn("gemini", ["--prompt", text]);'],
    [/shares this image name/u, "tools/a.ts", 'const image = "threadsift-bench";'],
    [/shares this image name/u, "tools/a.sh", "podman volume create threadsift-data"],
    [
      /another process can take this port/u,
      "devenv.nix",
      'while ss -ltn | grep -q ":$port "; do port=$((port + 1)); done',
    ],
    [/unreachable remote/u, "tools/a.sh", "curl -fsS https://x.example/v 2>/dev/null || echo none"],
    [/bills the owner/u, "tools/a.sh", "cat > w.toml <<E\n[ai]\nE"],
    [/is in its conclusion/u, "tools/a.ts", '["failure", "cancelled"].includes(run.status);'],
    [/is in its conclusion/u, "tools/a.sh", "case $status in\n  success) publish ;;\nesac"],
    [/pinned hash/u, "Containerfile", "ADD https://x.example/tool /usr/bin/tool"],
    [/into a shallow one/u, "tools/a.sh", "git pull --depth 1 origin main"],
    [/Bash 3\.2/u, "tools/a.sh", 'last="${names[-1]}"'],
    [/temporary file/u, "tools/a.sh", 'cd "$(mktemp -d)"'],
    [/temporary file/u, "tools/a.sh", "log=/tmp/run.$$"],
    [/at most 128 KiB/u, "tools/a.sh", 'node read.js "$(cat)"'],
    [/at most 128 KiB/u, "tools/a.sh", 'input=$(cat)\necho "$(jq --arg text "$input" .)"'],
    [
      /before the build/u,
      "package.json",
      '"deploy": "wrangler d1 execute db --file a.sql && build"',
    ],
    [/still asks the registry/u, "tools/a.ts", 'const env = { COREPACK_ENABLE_NETWORK: "0" };'],
    [
      /builds only when/u,
      "devenv.nix",
      'processes.worker.exec = "[ -d dist/web ] || ./node_modules/.bin/vite build";',
    ],
    [/builds only when/u, "tools/a.sh", "test -e dist/index.html || pnpm run build:web"],
    [/builds only when/u, "tools/a.sh", "[[ ! -d dist ]] && pnpm build"],
    [
      /builds only when/u,
      "tools/a.sh",
      "if [ ! -f dist/index.html ]; then\n  echo building\n  cf build --mode live\nfi",
    ],
    [
      /builds only when/u,
      "tools/a.sh",
      "if [ -d dist ]; then\n  echo built\nelse\n  vite build\nfi",
    ],
    [
      /builds only when/u,
      "tools/a.sh",
      'podman image exists "$image" || podman build --tag "$image" .',
    ],
    [
      /builds only when/u,
      "tools/a.sh",
      'docker image inspect "$image" >/dev/null 2>&1 || {\n  echo building\n  docker build --tag "$image" .\n}',
    ],
    [/builds only when/u, "tools/a.sh", "[ -d dist ] && exit 0\npnpm run build"],
    [/builds only when/u, "tools/a.sh", "if ls dist/*.js >/dev/null; then exit 0; fi\nvite build"],
    [/builds only when/u, "tools/a.sh", "bundle() {\n  vite build\n}\n[ -d dist ] || bundle"],
    [/builds only when/u, "tools/a.sh", '[ -n "$(ls dist)" ] || vite build'],
    [
      /builds only when/u,
      "package.json",
      '"dev": "if [ ! -d dist/web ]; then pnpm run build:web; fi && node serve.ts",',
    ],
    [
      /builds only when/u,
      ".github/workflows/w.yml",
      "jobs:\n  one:\n    steps:\n      - run: find dist -newer src | grep -q . || pnpm run build",
    ],
    [
      /builds only when/u,
      "devenv.nix",
      '    "web:build" = {\n      exec = "pnpm run build:web";\n      status = "test -d dist/web";\n    };',
    ],
    [/builds only when/u, "tools/a.sh", "test -d dist ||\n  pnpm run build:web"],
    [/builds only when/u, "tools/a.sh", "[ ! -d dist ] && # first run\n\n  vite build"],
    [
      /builds only when/u,
      "tools/a.sh",
      'if [ -d dist ]; then echo "pnpm run build:web"; else pnpm run build:web; fi',
    ],
  ])("refuses %s in another form", (message, path, bad) => {
    const found = commandProblems([{ path, text: bad }]);

    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0] ?? "", message);
  });
});

describe("the command rules allow", () => {
  it.each<[string, path: string, good: string]>([
    [
      "a download whose list of hashes is in git",
      "tools/a.sh",
      "curl -fsSLO https://x.example/a.tgz\nsha256sum --check tools/a.sha256\ntar -xf a.tgz",
    ],
    [
      "a download compared by hand",
      "tools/a.sh",
      'curl -fsSLo a.tgz https://x.example/a.tgz\n[[ $(sha256sum a.tgz) == "$HASH  a.tgz" ]]\ntar -xf a.tgz',
    ],
    [
      "a migration that no deploy follows",
      "package.json",
      '"migrate:live": "cf d1 migrations apply live"',
    ],
    ["a setting of npm itself", "tools/a.sh", "npm_config_loglevel=error npm pack"],
    [
      "an outside model in a scratch folder",
      "tools/a.sh",
      'at=$(mktemp -d)\ntrap \'rm -r "$at"\' EXIT\ngit archive HEAD | tar -x -C "$at"\ncodex exec -C "$at" "$prompt"',
    ],
    [
      "an outside model that a tool starts in a scratch folder",
      "tools/a.ts",
      'await inScratch("review-", async (at) => {\n  copyTracked(at);\n  spawn("codex", ["exec", prompt], {\n    cwd: at,\n  });\n});',
    ],
    [
      "a remote whose exit code is kept",
      "tools/a.sh",
      "git fetch origin main > /dev/null 2>&1 || status=$?",
    ],
    [
      "a migration after the build of its own job",
      ".github/workflows/w.yml",
      "jobs:\n  two:\n    steps:\n      - run: cf build\n      - run: cf d1 migrations apply live",
    ],
    ["an answer kept as data", "tools/a.sh", "curl -fsS https://x.example/health > health.json"],
    ["a hint that names the build", "tools/a.sh", '[ -d dist ] || echo "run pnpm run build first"'],
    [
      "a function that only names the build",
      "tools/a.sh",
      'hint() {\n  echo "run vite build"\n}\n[ -d dist ] || hint',
    ],
    ["a build that a setting turns off", "tools/a.sh", '[ -n "${SKIP_WEB:-}" ] || vite build'],
    [
      "a build for the mode asked for",
      "tools/a.sh",
      'if [ "$target" = live ]; then\n  cf build --mode live\nfi',
    ],
    [
      "a build with another file when there is one",
      "tools/a.sh",
      "if [ -f Containerfile.local ]; then\n  podman build -f Containerfile.local .\nelse\n  podman build .\nfi",
    ],
    ["a build after a check that fails", "tools/a.sh", "[ -d web ] || exit 1\nvite build"],
    [
      "a build after an input is added",
      "tools/a.sh",
      '[ -f token ] && args+=(--secret token)\npodman build "${args[@]}" .',
    ],
    ["a check of what was built", "tools/a.sh", "pnpm run build\n[ -d dist ] || exit 1"],
    [
      "a build that another step left",
      ".github/workflows/w.yml",
      "jobs:\n  one:\n    steps:\n      - run: |\n          [ -f notes ] && exit 0\n      - run: pnpm run build",
    ],
  ])("%s", (_name, path, good) => {
    assert.deepEqual(commandProblems([{ path, text: good }]), []);
  });
});

describe("the setup rules", () => {
  it("refuses a file outside every tsconfig, one the lint skips, and a parent nobody makes", () => {
    const tree = {
      tracked: new Set(["src/a.ts", "bench/b.cts", "vendor/c.ts", "app/lib/d.ts"]),
      projects: [
        { path: "tsconfig.json", include: ["src/**/*.ts", "vendor/*.ts"], exclude: [] },
        { path: "app/tsconfig.json", extends: "./made/base.json", include: ["lib"], exclude: [] },
      ],
      lintIgnores: ["vendor/**"],
      installScripts: new Set<string>(),
    };

    assert.deepEqual(
      typeScopeProblems(tree).map((problem) => problem.split(":", 1)[0]),
      ["bench/b.cts", "vendor/c.ts", "app/tsconfig.json"],
    );
    assert.deepEqual(
      typeScopeProblems({
        ...tree,
        tracked: new Set(["src/a.ts", "app/lib/d.ts"]),
        installScripts: new Set(["app/package.json"]),
      }),
      [],
    );
  });

  it("refuses a private path that a COPY would take into the image", () => {
    assert.equal(contextProblems("COPY --parents src notes ./"), 1);
    assert.equal(contextProblems("COPY notes notes", "notes/private"), 0);
    assert.equal(contextProblems("COPY src src\nCOPY --from=build /app/notes notes"), 0);
    assert.equal(contextProblems("COPY . ."), 1);
    assert.equal(contextProblems("ADD ./notes \\\n  notes/"), 1);
    assert.equal(contextProblems("COPY . .", "docs", ".env\n.vars*"), 2);
    assert.equal(contextProblems("COPY . .", ".env", ".env"), 1);
    assert.equal(contextProblems("COPY src src", ".env", ".env"), 1);
    assert.equal(contextProblems("COPY . .", "**/.env\n!.env", ".env"), 1);
    assert.equal(contextProblems("COPY . .", "**/.env\n**/.vars*", ".env\n.vars*"), 0);
    assert.equal(contextProblems("COPY src/a.ts ./", "docs", ".env"), 0);
    assert.match(
      buildContextProblems("FROM scratch", [{ path: ".gitignore", text: "private" }], "").join(""),
      /nothing compares it/u,
    );
  });

  it("refuses a task beside the install and a hook on a Git event", () => {
    assert.deepEqual(devenvProblems(devenv("web:build", "manual")), []);
    assert.equal(devenvProblems(devenv("devenv:enterShell", "manual")).length, 1);
    assert.equal(devenvProblems(devenv("web:build", "pre-commit")).length, 1);
    assert.match(devenvProblems("{\n}").join(""), /nothing checks them/u);
    assert.equal(
      devenvProblems(
        `${devenv("web:build", "manual").slice(0, -1)}  tasks."icons:draw".exec = "node tools/icons.ts";\n  git-hooks.hooks.typos.enable = true;\n}`,
      ).length,
      2,
    );
  });
});
