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
        { path: ".github/workflows/w.yml", text: `${head}\npermissions: {}\njobs:\n${jobs}` },
      ],
      new Map([
        ["tools/scan.sh", 'echo "${SCAN_KEY:?}"'],
        ["tools/keys.ts", "print(SCAN_KEY)"],
      ]),
    ),
  );
}

const job = (body: string, name = "one"): string =>
  `  ${name}:\n    timeout-minutes: 5\n    permissions: {}\n${body.replaceAll(/^/gmu, "    ")}\n`;

const PUSH = "on: push";
const TAGS = 'on:\n  push:\n    tags: ["v*"]';
const BOTH = "on: [push, pull_request]";
const SECRET = "env:\n  KEY: ${{ secrets.STORE_KEY }}\n";
const GATE = job(
  "needs: [one]\nif: always()\nsteps:\n  - run: echo '${{ toJSON(needs) }}'",
  "gate",
);

const grouped = (text: string) => workflow(job("steps: []"), `${PUSH}\nconcurrency:\n${text}`);

const contextProblems = (containerfile: string, dockerignore = "docs") =>
  buildContextProblems(containerfile, "notes/private/\n*.log\n", dockerignore).length;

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
    ],
    [
      /reads a secret and also runs for a pull request/u,
      job(`${SECRET}steps: []`),
      job(`${SECRET}environment: live\nsteps: []`),
      BOTH,
    ],
    [
      /restores the cache of ~\/\.cache\/tool/u,
      job("permissions2: 0\nsteps:\n  - uses: ./.github/actions/setup").replace(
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
      /moves a shared branch for every tag/u,
      job("steps:\n  - run: git push origin HEAD:refs/heads/stable"),
      job(
        "steps:\n  - if: steps.plan.outputs.move == 'true'\n    run: git push origin HEAD:refs/heads/stable",
      ),
      TAGS,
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
      job('steps:\n  - run: podman push "$IMAGE:1.2.3"'),
      job('steps:\n  - run: skopeo inspect "$IMAGE:1.2.3" || podman push "$IMAGE:1.2.3"'),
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
      /moves a shared branch for every tag/u,
      job(
        "steps:\n  - if: steps.cache.hit != 'true'\n    run: git push --force origin HEAD:stable",
      ),
      TAGS,
    ],
    [
      /moves a shared branch for every tag/u,
      job("steps:\n  - run: gh api -X PATCH repos/a/b/git/refs/heads/stable -f sha=$sha"),
      TAGS,
    ],
    [
      /without looking up/u,
      job("steps:\n  - uses: docker/build-push-action@v7\n    with:\n      tags: a/b:1"),
    ],
    [/without looking up/u, job('steps:\n  - run: docker buildx build --push --tag "$IMAGE:1" .')],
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
      "RUN npm install --global /tmp/tool-1.tgz",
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
    [/always build/u, "devenv.nix", "[ -f dist/app.js ] || pnpm run build", "pnpm run build"],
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
      "tools/a.ts",
      "await closed(server.close());\nreturn address.port;",
      "server.listen(0);\nreturn address.port;",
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
    [
      /keep the query string/u,
      "cloudflare.config.ts",
      "logs: { enabled: true, invocationLogs: true }",
      "logs: { enabled: true, invocationLogs: true }, redactQueryString: true",
    ],
    [/bills the owner/u, "tools/a.ts", "env: { DB: db, AI: bindings.ai() }", "env: { DB: db }"],
    [
      /shares this port/u,
      "bench.config.ts",
      "const API_PORT = 4100;",
      "const API_PORT = 4100;\nprobe.listen(API_PORT);",
    ],
  ])("refuses %s", (message, path, bad, good) => {
    const found = commandProblems([{ path, text: bad }]);

    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0] ?? "", message);
    assert.deepEqual(commandProblems([{ path, text: good }]), []);
  });

  it.each<[RegExp, path: string, bad: string]>([
    [/shares this image name/u, "tools/a.sh", "podman build -t threadsift ."],
    [/shares this image name/u, "tools/a.ts", 'run("podman", ["run", "--name", "threadsift-db"]);'],
    [/shares this port/u, "devenv.nix", "vite preview --port 4173"],
    [/shares this port/u, "tools/a.sh", "PORT=8787 node server.js"],
    [/shares this port/u, "tools/a.ts", "const previewPort = 4_173;"],
    [
      /another process can take this port/u,
      "tools/a.ts",
      "const { port } = probe.address();\nawait new Promise((done) => probe.close(done));\nstart(port);",
    ],
    [
      /another process can take this port/u,
      "tools/a.ts",
      "const chosen = probe.address().port;\nprobe.close();\nreturn chosen;",
    ],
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
    [/Bash 3\.2/u, ".agents/setup", "name=${name,,}"],
    [/temporary file/u, "tools/a.sh", 'other=1\nlocal work="$(mktemp)"\ntrap \'rm "$other"\' EXIT'],
    [
      /at most 128 KiB/u,
      "tools/a.sh",
      'read_it() {\n  local text=$(</dev/stdin)\n  jq --arg text "${text}" .\n}',
    ],
    [/at most 128 KiB/u, "tools/a.sh", 'event=$(cat)\npath=$(node -e "$read" "$event")'],
    [/before the build/u, "tools/a.sh", "wrangler d1 migrations apply db --remote\npnpm run build"],
    [/always build/u, "tools/a.sh", "if [[ ! -d dist/web ]]; then\n  pnpm run build:web\nfi"],
    [
      /always build/u,
      "tools/a.sh",
      'podman image exists "$image" || podman build --tag "$image" .',
    ],
    [/outside model/u, "tools/a.ts", 'spawn("gemini", ["--prompt", text]);'],
  ])("refuses %s in another form", (message, path, bad) => {
    const found = commandProblems([{ path, text: bad }]);

    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0] ?? "", message);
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
    assert.match(
      buildContextProblems("FROM scratch", "notes/private/", "").join(""),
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
