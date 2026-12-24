interface TestDatabase {
  readonly prepare: (query: string) => { readonly all: () => Promise<{ results: unknown }> };
}

type TestMigrations = ReadonlyArray<{ readonly name: string; readonly queries: Array<string> }>;

declare module "cloudflare:test" {
  export function applyD1Migrations(
    database: TestDatabase,
    migrations: TestMigrations,
  ): Promise<void>;
}

declare module "cloudflare:workers" {
  export const env: {
    readonly AI?: unknown;
    readonly DB: TestDatabase;
    readonly SETUP_CODE: string;
    readonly TEST_MIGRATIONS: TestMigrations;
  };
  export const exports: {
    readonly default: { readonly fetch: (request: Request) => Promise<Response> };
  };
}
