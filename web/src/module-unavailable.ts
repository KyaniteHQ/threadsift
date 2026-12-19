export class ModuleUnavailable extends Error {}

export function reloadPage(): void {
  window.location.reload();
}

export function unavailable(cause: unknown): never {
  throw new ModuleUnavailable("a code chunk did not load", { cause });
}

export function once<Loaded>(load: () => Promise<Loaded>): () => Promise<NoInfer<Loaded>> {
  let loading: Promise<Loaded> | null = null;

  return () => {
    loading ??= load().catch(unavailable);

    return loading;
  };
}
