import { repositoryFiles, textAt } from "../repository.ts";
import { automationProblems } from "./automation.ts";

const problems = automationProblems(repositoryFiles(), textAt);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
