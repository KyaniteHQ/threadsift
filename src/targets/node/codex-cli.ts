import { writeFile } from "node:fs/promises";

import { refusedAi } from "../../core/contract/ai-contract.ts";
import type { AiTaskRequest, ResolvedCliConnection } from "../../core/contract/ai-contract.ts";
import { CODEX_PROVIDER } from "../../core/contract/provider-families.ts";
import { PROBE_MS } from "../../core/contract/request-waits.ts";
import type { PictureMaker, PictureRun } from "../../core/kernel/ai-runtime.ts";
import { loggable, report } from "../../core/kernel/failure-log.ts";
import { findBinary } from "./cli-process.ts";
import { boundaryOf, boundedArguments } from "./codex-boundary.ts";
import type { Boundary } from "./codex-boundary.ts";
import { codexHomeOf, reserveCodexHome } from "./codex-home.ts";
import type { CodexHome } from "./codex-home.ts";
import { leftPicturesRemoved, takenPicture } from "./codex-pictures.ts";
import {
  bundledCatalog,
  inRunFolders,
  spawnCodex,
  surfaceArguments,
  taskArguments,
} from "./codex-process.ts";
import type { Installation, Purpose, RunFolders } from "./codex-process.ts";
import { loginStatusOf, planLoginOf, readOutcome, surfaceOf } from "./codex-protocol.ts";
import type { ToollessCatalog } from "./codex-protocol.ts";
import { inSlot } from "./slots.ts";
import type { Slots } from "./slots.ts";
import {
  STDOUT_CAP,
  SlottedCli,
  endRefusal,
  exitCode,
  outputSchema,
  promptOf,
  signInFrom,
} from "./slotted-cli.ts";
import type { Attempt, SignIn } from "./slotted-cli.ts";

const BINARY = "codex";
const SURFACE_MS = 60_000;
const TURN_MS = 60_000;
const PICTURE_MS = 5 * 60_000;
const PICTURE_EFFORT = "low";
const KEPT_OUTPUT = { cap: STDOUT_CAP, keep: true } as const;
const RECOMMENDED = { model: "gpt-6.2-sol", effort: "medium" } as const;

export interface CodexEnvironment extends CodexHome {
  readonly path: string;
}

function notMade(reason: "busy" | "login" | "surface", kind: "failed" | "not-tried") {
  report("picture-not-made", { reason });

  return { kind };
}

class CodexCli extends SlottedCli {
  readonly provider = CODEX_PROVIDER;
  readonly recommendation;
  readonly modelList;
  readonly pictures: PictureMaker | null;
  private readonly installation: Readonly<Installation>;
  private readonly catalog: Readonly<ToollessCatalog>;

  constructor(
    installation: Readonly<Installation>,
    catalog: Readonly<ToollessCatalog>,
    boundary: Readonly<Boundary> | null,
    slots: Slots,
  ) {
    super(slots);
    this.pictures = boundary === null ? null : (request) => this.picture(boundary, request);
    this.installation = installation;
    this.catalog = catalog;
    this.recommendation =
      this.modelChoice(RECOMMENDED.model)?.levels.includes(RECOMMENDED.effort) === true
        ? RECOMMENDED
        : undefined;

    const unset = this.modelChoice(this.recommendation?.model ?? null);

    this.modelList = {
      source: "cli",
      models: catalog.models
        .filter(({ visible }) => visible)
        .map(({ slug, label, levels }) => ({ id: slug, label, efforts: levels })),
      unset: { id: unset?.slug, efforts: unset?.levels },
    } as const;
  }

  async surfacesPass(): Promise<boolean> {
    const text = this.resolve({ provider: CODEX_PROVIDER, choice: "recommended" });

    if (text.kind === "refused") return false;

    const runs = [
      { purpose: "text", config: text },
      { purpose: "picture", config: this.pictureConfig() },
    ] as const;

    const refusals = await Promise.all(
      runs.map(({ purpose, config }) =>
        inRunFolders((folders) =>
          this.unsafeSurface(folders, config, purpose, this.shutdown.signal),
        ),
      ),
    );

    return refusals.every((refusal) => refusal === null);
  }

  protected async probe(signal: AbortSignal, read = loginStatusOf): Promise<SignIn> {
    const end = await inRunFolders((folders) =>
      spawnCodex(this.installation, folders, ["login", "status"], "", signal, {
        cap: STDOUT_CAP,
        keep: false,
      }),
    );

    return signInFrom(end, read);
  }

  protected modelChoice(model: string | null) {
    return model === null
      ? this.catalog.models.find((choice) => choice.visible)
      : this.catalog.models.find(({ slug }) => slug === model);
  }

  protected attempt<Result>(
    task: AiTaskRequest<Result>,
    signal: AbortSignal,
  ): Promise<Attempt<Result>> {
    return inRunFolders(async (folders) => {
      await writeFile(folders.schemaFile, outputSchema(task.schema));

      const unsafe = await this.unsafeSurface(folders, task.config, "text", signal);

      if (unsafe !== null) return { result: unsafe, code: null };

      const end = await spawnCodex(
        this.installation,
        folders,
        taskArguments(folders, task.config, "text"),
        promptOf(task),
        signal,
        KEPT_OUTPUT,
      );

      const result = this.outcome(end, ({ stdout, code }) =>
        readOutcome(task.schema, stdout, code),
      );

      return { result, code: exitCode(end) };
    });
  }

  private async picture(boundary: Readonly<Boundary>, request: string): Promise<PictureRun> {
    const turn = this.stopOn(AbortSignal.timeout(TURN_MS));
    const run = await inSlot(this.slots, turn, () => this.drawn(boundary, request));

    if (run === null) return notMade("busy", "not-tried");

    return run.kind === "failed" && this.shutdown.signal.aborted ? { kind: "not-tried" } : run;
  }

  private async drawn(boundary: Readonly<Boundary>, request: string): Promise<PictureRun> {
    const stop = this.stopOn(AbortSignal.timeout(PICTURE_MS));
    const probing = AbortSignal.any([stop, AbortSignal.timeout(PROBE_MS)]);
    const login = await this.probe(probing, planLoginOf);

    if (login === "signed-out") return { kind: "not-tried" };

    if (login === "unknown") return notMade("login", "failed");

    const config = this.pictureConfig();

    return inRunFolders(async (folders) => {
      const unsafe = await this.unsafeSurface(folders, config, "picture", stop);

      if (unsafe !== null) return notMade("surface", "failed");

      const args = taskArguments(folders, config, "picture");

      return takenPicture(this.installation.home, () =>
        spawnCodex(
          { ...this.installation, binary: boundary.setpriv },
          folders,
          boundedArguments(boundary, this.installation, folders.root, args),
          request,
          stop,
          KEPT_OUTPUT,
        ),
      );
    });
  }

  private pictureConfig() {
    const model = this.recommendation?.model ?? null;
    const effort = this.modelChoice(model)?.levels.find((level) => level === PICTURE_EFFORT);

    return { kind: "cli", model, effort } as const;
  }

  private async unsafeSurface(
    folders: Readonly<RunFolders>,
    config: ResolvedCliConnection,
    purpose: Purpose,
    signal: AbortSignal,
  ) {
    await writeFile(folders.catalogFile, this.catalog.bytes);

    const end = await spawnCodex(
      this.installation,
      folders,
      surfaceArguments(folders, config, purpose),
      "",
      AbortSignal.any([signal, AbortSignal.timeout(SURFACE_MS)]),
      KEPT_OUTPUT,
    );

    if (end.kind !== "exited") return endRefusal(end);

    const surface = end.code === 0 ? surfaceOf(end.stdout) : null;

    if (surface === null) return refusedAi("unreachable");

    if (surface.tools.length === 0 && surface.foreignTexts === 0) return null;
    report("codex-surface-refused", {
      tools: surface.tools.map((tool) => loggable(tool)),
      foreignTexts: surface.foreignTexts,
    });

    return refusedAi("provider-unavailable");
  }
}

export async function codexCli(environment: Readonly<CodexEnvironment>, slots: Slots) {
  const binary = await findBinary(environment.path, BINARY);

  if (binary === null) return { provider: CODEX_PROVIDER, reason: "binary-missing" } as const;

  const home = codexHomeOf(environment);
  const refused = await reserveCodexHome(home);

  if (refused !== null) {
    report("codex-home-refused", { path: loggable(refused) });

    return { provider: CODEX_PROVIDER, reason: "home-refused" } as const;
  }

  await leftPicturesRemoved({ home, dataDir: environment.dataDir });

  const installation = { binary, home };
  const catalog = await bundledCatalog(installation);

  if (catalog === null) {
    report("codex-catalog-refused", {});

    return { provider: CODEX_PROVIDER, reason: "catalog-refused" } as const;
  }

  return new CodexCli(installation, catalog, await boundaryOf(environment.path, binary), slots);
}
