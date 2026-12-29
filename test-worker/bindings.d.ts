interface TestDatabase {
  readonly prepare: (query: string) => { readonly all: () => Promise<{ results: unknown }> };
}

declare module "cloudflare:workers" {
  export const env: {
    readonly AI?: unknown;
    readonly DB: TestDatabase;
    readonly SETUP_CODE: string;
  };
  export const exports: {
    readonly default: {
      readonly fetch: (request: Request) => Promise<Response>;
      readonly scheduled: (options: { readonly cron: string }) => Promise<void>;
    };
  };
}
