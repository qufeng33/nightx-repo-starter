import { Logger } from "@nestjs/common";
import type { Connection } from "drizzle-orm/postgres";
import { expect, test } from "vite-plus/test";

import {
  MIGRATION_LOCK_KEY,
  assertMigrationsApplied,
  runMigrations,
} from "#/database/migrations.ts";

import { LogCapture } from "./helpers/log-capture.ts";
import { createTestApp } from "./helpers/test-app.ts";
import { clientConfig, connect, createTestDatabase, execute } from "./helpers/test-database.ts";

// 不输出迁移的进度日志：迁移不在应用中执行，Nest 的 Logger 默认向终端写带颜色的文本。
Logger.overrideLogger(false);

// 迁移建立的迁移记录表存在时，迁移已经执行过。
async function migrated(client: Connection): Promise<boolean> {
  const { rows } = await client.query(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as migrated",
    [],
    { mode: "object" },
  );
  return rows[0]?.migrated === true;
}

test("没有执行过迁移的库上，应用启动失败", async ({ onTestFinished }) => {
  const { database, drop } = await createTestDatabase("template1");
  onTestFinished(drop);
  await expect(
    createTestApp({ logCapture: new LogCapture(), database, environment: {}, controllers: [] }),
  ).rejects.toThrow(/^数据库有 \d+ 个迁移尚未执行：/);
});

test("代码中有迁移尚未执行时，检查失败并列出它", async ({ onTestFinished }) => {
  const { database, drop } = await createTestDatabase();
  onTestFinished(drop);
  // 删掉最新一个迁移的记录，如同代码中新加了这个迁移而数据库还没有执行；再记一个代码中没有的迁移，如同共用这个库的
  // 另一个分支执行过的。只有一个迁移时，不加这条记录，记录表就是空的，测不出按名称逐个比对。
  const [row] = await execute(
    database,
    "delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations) returning name",
  );
  await execute(
    database,
    "insert into drizzle.__drizzle_migrations (hash, created_at, name) values ('', 0, '99991231235959_other_branch')",
  );
  await expect(assertMigrationsApplied(clientConfig(database))).rejects.toThrow(
    `数据库有 1 个迁移尚未执行：${String(row?.name)}。`,
  );
});

// 滚动更新时，发布流程先为新版本执行迁移，旧版本的实例仍在这个库上启动。
test("数据库执行过代码中没有的迁移时，检查通过", async ({ onTestFinished }) => {
  const { database, drop } = await createTestDatabase();
  onTestFinished(drop);
  await execute(
    database,
    "insert into drizzle.__drizzle_migrations (hash, created_at, name) values ('', 0, '99991231235959_newer_release')",
  );
  await expect(assertMigrationsApplied(clientConfig(database))).resolves.toBeUndefined();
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
