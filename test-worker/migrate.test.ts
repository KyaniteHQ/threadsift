import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";

const MIGRATIONS = Object.keys(import.meta.glob("../migrations/*.sql")).map((path) =>
  path.slice("../migrations/".length),
);

const session = async () =>
  (await exports.default.fetch(new Request("https://instance.test/api/session"))).status;

it("applies each migration once when the first requests reach an empty database together", async () => {
  await expect(Promise.all([session(), session(), session()])).resolves.toStrictEqual([
    200, 200, 200,
  ]);

  const applied = await env.DB.prepare("select name from d1_migrations order by id").all();

  expect(MIGRATIONS.length).toBeGreaterThan(0);
  expect(applied.results).toStrictEqual(MIGRATIONS.map((name) => ({ name })));
});
