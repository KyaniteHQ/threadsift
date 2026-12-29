import { REPOSITORY_ROOT, textsAt } from "../../repository.ts";
import { SourceModel } from "./source-model.ts";
import { writeProblems } from "./write-rules.ts";

const [, , root = REPOSITORY_ROOT] = process.argv;
const problems = writeProblems(new SourceModel(textsAt("src/**/*.ts", root)));

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
