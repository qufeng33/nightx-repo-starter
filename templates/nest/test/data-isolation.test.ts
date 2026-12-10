import { Controller, type OnModuleInit } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { sql } from "drizzle-orm";
import { expect } from "vite-plus/test";

import type { Database } from "#/database/database.ts";

import { test } from "./helpers/test-app.ts";
import { execute } from "./helpers/test-database.ts";

// 应用初始化时写入一行。
@Controller()
class InitialWriter implements OnModuleInit {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async onModuleInit(): Promise<void> {
    await this.db.execute(sql`insert into notes values ('应用初始化')`);
  }
}

test.override("controllers", [InitialWriter]);

// 表在应用初始化之前建好：应用在第一个用例开始前才初始化。
test.beforeAll(async ({ database }) => {
  await execute(database, "create table notes (body text not null)");
  await execute(database, "insert into notes values ('beforeAll')");
});

// 只用 database，不依赖 app：清理早于 beforeEach，不靠夹具之间的依赖。
test.beforeEach(async ({ database }) => {
  await execute(database, "insert into notes values ('beforeEach')");
});

// 同一个用例执行两次：两次都只看到本次 beforeEach 写入的行，应用初始化、beforeAll 与上一次执行写入的都已清理。
test("每个用例开始前清理，晚于应用初始化，早于 beforeEach", { repeats: 1 }, async ({ db }) => {
  const { rows } = await db.execute(sql`select body from notes`);
  expect(rows).toEqual([{ body: "beforeEach" }]);
  await db.execute(sql`insert into notes values ('用例')`);
});
