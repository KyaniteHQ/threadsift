import { z } from "zod";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { NameListSchema } from "../../../core/contract/item-wire.ts";
import { parseJsonText } from "../../../core/contract/json-text.ts";
import { exceedsNoteLimit } from "../../../core/contract/note-contract.ts";
import { githubRepos, notes } from "../../../core/kernel/schema.ts";

const DESCRIPTION_MAX_CODE_POINTS = 10_000;
const TOPICS_MAX_BYTES = 100_000;

function isNameList(text: string): boolean {
  return (
    utf8Length(text) <= TOPICS_MAX_BYTES && parseJsonText(NameListSchema, text)?.success === true
  );
}

export const BOUNDED_CELLS: ReadonlyArray<readonly [string, z.ZodType]> = [
  [
    `github_repos.${githubRepos.description.name}`,
    z.string().refine((text) => codePointCount(text) <= DESCRIPTION_MAX_CODE_POINTS),
  ],
  [`github_repos.${githubRepos.topics.name}`, z.string().refine((text) => isNameList(text))],
  [`notes.${notes.body.name}`, z.string().refine((text) => !exceedsNoteLimit(text))],
];
