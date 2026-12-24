import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { assertExamplesAccepted } from "./bot-skills-examples.ts";
import { DOC_PATHS, SKILL_PATH, botFile, proseOf, spansOf } from "./bot-skills-reader.ts";

describe("the Threadsift bot files say only what the script, the API and the schemas contain", () => {
  const skill = botFile(SKILL_PATH);

  it("shows a thread, a Digest and answers that the production schemas accept", () => {
    assertExamplesAccepted();
    assert.ok(spansOf(proseOf(skill.text)).includes('{ "unavailable": true }'));
  });

  it("writes text to a file only through a heredoc whose delimiter is the word mark printed, in single quotes, on every line of every bot text that has a heredoc", () => {
    const heredocs = DOC_PATHS.flatMap((path) =>
      [...botFile(path).text.matchAll(/^(.*?)<<-?\s*(\S+)/gmu)].map(
        ([, command = "", delimiter = ""]) => ({
          path,
          command: command.trim(),
          delimiter,
        }),
      ),
    );

    assert.ok(heredocs.length > 0);

    for (const { path, command, delimiter } of heredocs) {
      assert.match(delimiter, /^'TS_<hex[12]?>'$/u, path);
      assert.match(
        command,
        /^(?:~\/threadsift\/)?threadsift\.sh (?:write|append) [a-z]+-<hex[12]?>\.(?:json|txt)$/u,
        path,
      );
    }

    assert.ok(skill.text.includes("\n  TS_<hex1>\n"));
  });
});
