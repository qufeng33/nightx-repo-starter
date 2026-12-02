import type { Connection } from "drizzle-orm/postgres";
import { expect } from "vite-plus/test";

import { MIGRATION_LOCK_KEY, runMigrations } from "#/database/migrations.ts";

import { test } from "./helpers/test-app.ts";
import { clientConfig, connect, createTestDatabase } from "./helpers/test-database.ts";

// 应用的库是空库 template1 的副本，启动时从头执行迁移。
test.override("template", "template1");

// 迁移建立的迁移记录表存在时，迁移已经执行过。
async function migrated(client: Connection): Promise<boolean> {
  const { rows } = await client.query(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as migrated",
    [],
    { mode: "object" },
  );
  return rows[0]?.migrated === true;
}

test("应用启动时在空库上执行迁移", async ({ app, database, onTestFinished }) => {
  const response = await app.inject({ method: "GET", url: "/readyz" });
  expect(response.statusCode, response.body).toBe(200);
  const client = await connect(database);
  onTestFinished(() => client.end());
  expect(await migrated(client)).toBe(true);
});

test("咨询锁被占用时，迁移等到锁释放后才执行", { timeout: 20_000 }, async ({ onTestFinished }) => {
  // onTestFinished 按登记的逆序执行。用例在哪一步失败都按这个顺序清理：关闭持锁的连接，锁随之释放；等迁移结束，
  // 它的连接关闭；最后删库。
  const { database, drop } = await createTestDatabase("template1");
  onTestFinished(drop);
  const client = await connect(database);
  let settled = Promise.resolve();
  onTestFinished(() => settled);
  onTestFinished(() => client.end());
  await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
  const migration = runMigrations(clientConfig(database));
  // 迁移的错误由下面的 await 报告；这里只为清理时等它结束。
  settled = migration.catch(() => undefined);

  // 等到迁移的连接排在这把锁上，再确认迁移还没有执行。库是这个用例新建的，排队的只有迁移。
  await expect
    .poll(
      async () => {
        const { rows } = await client.query(
          "select count(*)::int as waiting from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())",
          [],
          { mode: "object" },
        );
        return rows[0]?.waiting;
      },
      { timeout: 10_000, interval: 50, message: "迁移没有排在咨询锁上" },
    )
    .toBe(1);
  expect(await migrated(client)).toBe(false);

  await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);
  await migration;
  expect(await migrated(client)).toBe(true);
});
