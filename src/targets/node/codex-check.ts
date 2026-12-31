import { isUnavailable } from "../../core/kernel/ai-runtime.ts";
import { codexCli } from "./codex-cli.ts";
import { nodeEnvironment } from "./environment.ts";
import { Slots } from "./slots.ts";

const codex = await codexCli(nodeEnvironment().operator.codex, new Slots(1));

process.exitCode =
  isUnavailable(codex) || codex.pictures === null || !(await codex.surfacesPass()) ? 1 : 0;
