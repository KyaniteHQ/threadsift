import type { Reporter, TestModule, Vitest } from "vitest/node";

export default class PassedPerFile implements Reporter {
  #filtered = false;

  onInit(vitest: Vitest): void {
    this.#filtered = vitest.config.testNamePattern !== undefined;
  }

  onTestRunEnd(modules: ReadonlyArray<TestModule>): void {
    if (this.#filtered) return;

    for (const module of modules) {
      const failed = module.state() === "failed";
      const passed = module.children.allTests("passed").next().done === false;

      if (failed || passed) continue;

      process.stderr.write(`${module.relativeModuleId}: no test passed\n`);
      process.exitCode = 1;
    }
  }
}
