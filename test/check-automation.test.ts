import assert from "node:assert/strict";

import { describe, it } from "vitest";

import {
  earlyMigrations,
  privateFilesInImage,
  pullRequestSecrets,
} from "../tools/checks/automation.ts";

const job = (body: string) => `  one:\n${body.replaceAll(/^/gmu, "    ")}\n`;

const secrets = (body: string, on = "[push, pull_request]") =>
  pullRequestSecrets(new Map([[".github/workflows/w.yml", `on: ${on}\njobs:\n${job(body)}`]]))
    .length;

const early = (path: string, text: string) => earlyMigrations(new Map([[path, text]])).length;

const image = (containerfile: string, dockerignore = "docs", gitignore = "notes/private/") =>
  privateFilesInImage(containerfile, new Map([[".gitignore", gitignore]]), dockerignore).length;

const SECRET = "env:\n  KEY: ${{ secrets.STORE_KEY }}\n";
const IN_WORKFLOW = "jobs:\n  one:\n    steps:\n      - run: cf build\n";
const MIGRATES = "      - run: cf d1 migrations apply live";

describe("a secret in a run for a pull request", () => {
  it("is refused in each form", () => {
    assert.equal(secrets(`${SECRET}steps: []`), 1);
    assert.equal(secrets(`${SECRET}steps: []`, "pull_request_target"), 1);
    assert.equal(secrets("uses: ./.github/workflows/x.yml\nsecrets: inherit"), 1);
    assert.equal(secrets('steps:\n  - run: echo "${{ toJSON(secrets) }}"'), 1);
    assert.equal(
      secrets(
        `${SECRET}if: github.event_name == 'push' || github.event_name == 'pull_request'\nsteps: []`,
      ),
      1,
    );
  });

  it("is refused in a workflow that such a run calls", () => {
    const calls = `on: pull_request\njobs:\n${job("uses: ./.github/workflows/b.yml")}`;
    const called = `on: workflow_call\njobs:\n${job(`${SECRET}steps: []`)}`;

    assert.equal(
      pullRequestSecrets(
        new Map([
          [".github/workflows/a.yml", calls],
          [".github/workflows/b.yml", called],
        ]),
      ).length,
      1,
    );
  });

  it("is allowed in an environment, on a push alone and as the workflow token", () => {
    assert.equal(secrets(`${SECRET}environment: live\nsteps: []`), 0);
    assert.equal(secrets(`${SECRET}steps: []`, "push"), 0);
    assert.equal(secrets(`${SECRET}if: github.event_name == 'push'\nsteps: []`), 0);
    assert.equal(secrets("env:\n  KEY: ${{ secrets.GITHUB_TOKEN }}\nsteps: []"), 0);
  });
});

describe("a migration of a real database", () => {
  it("is refused before the build", () => {
    assert.equal(
      early("tools/a.sh", "wrangler d1 migrations apply db --remote\npnpm run build"),
      1,
    );
    assert.equal(
      early(
        "package.json",
        '"build": "cf build",\n"deploy": "cf d1 migrations apply x && cf deploy"',
      ),
      1,
    );
    assert.equal(
      early(".github/workflows/w.yml", `${IN_WORKFLOW}  two:\n    steps:\n${MIGRATES}`),
      1,
    );
    assert.equal(
      early(
        "devenv.nix",
        '    "live:build" = {\n      exec = "cf build";\n    };\n    "live:deploy" = {\n      exec = "cf d1 migrations apply live && cf deploy";\n    };',
      ),
      1,
    );
  });

  it("is allowed after the build, alone, and on a local database", () => {
    assert.equal(early("tools/a.sh", "pnpm run build\ncf d1 migrations apply live"), 0);
    assert.equal(early(".github/workflows/w.yml", `${IN_WORKFLOW}${MIGRATES}`), 0);
    assert.equal(early("package.json", '"migrate:live": "cf d1 migrations apply live"'), 0);
    assert.equal(early("tools/a.sh", "cf d1 migrations apply db --local"), 0);
  });
});

it("refuses a private path that a COPY would take into the image", () => {
  assert.equal(image("COPY --parents src notes ./"), 1);
  assert.equal(image("COPY notes notes", "notes/private"), 0);
  assert.equal(image("COPY src src\nCOPY --from=build /app/notes notes"), 0);
  assert.equal(image("COPY . ."), 1);
  assert.equal(image("ADD ./notes \\\n  notes/"), 1);
  assert.equal(image("COPY . .", "docs", ".env\n.vars*"), 2);
  assert.equal(image("COPY . .", ".env", ".env"), 1);
  assert.equal(image("COPY src src", ".env", ".env"), 1);
  assert.equal(image("COPY . .", "**/.env\n!.env", ".env"), 1);
  assert.equal(image("COPY . .", "**/.env\n**/.vars*", ".env\n.vars*"), 0);
  assert.equal(image("COPY src/a.ts ./", "docs", ".env"), 0);
  assert.equal(image("FROM scratch"), 1);
});
