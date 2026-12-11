import { randomUUID } from "node:crypto";

import { Logger } from "@nestjs/common";
import { expect, inject } from "vite-plus/test";

import { runMigrations } from "#/database/migrations.ts";

import { TEST_PASSWORD, createUser } from "./factories/users.ts";
import { me, signIn } from "./helpers/auth.ts";
import { test as baseTest } from "./helpers/test-app.ts";
import { clientConfig, execute } from "./helpers/test-database.ts";

// 不输出迁移的进度日志：迁移在应用创建之前执行，Nest 的 Logger 此时默认向终端写带颜色的文本。
Logger.overrideLogger(false);

const ROLE_PASSWORD = "test";

// 按 README 的「数据库」分开账号：迁移账号拥有这个库，执行迁移；应用账号只读写数据。库复制自空库，授权之后才执行
// 迁移，应用账号对迁移建立的模式、表与序列的权限都来自默认权限。
const test = baseTest
  .override("template", "template1")
  .extend("appAccount", { scope: "file" }, async ({ testDatabase }, { onCleanup }) => {
    const { database } = testDatabase;
    const suffix = randomUUID().replaceAll("-", "");
    const migrator = `migrator_${suffix}`;
    const app = `app_${suffix}`;
    const server = inject("databaseServer");
    await execute(server, `create role ${migrator} login password '${ROLE_PASSWORD}'`);
    await execute(server, `create role ${app} login password '${ROLE_PASSWORD}'`);
    // 角色属于整个服务器，不随库删除。同 PostgreSQL 文档 DROP ROLE 的做法：先把它们拥有的对象（包括这个库）转给
    // 超级用户，再撤销它们在库中的权限，最后删除角色。应用关闭之后、删库之前执行。两个角色写在一条 DROP OWNED 中时，
    // PostgreSQL 15 报 `could not find tuple for default ACL`，所以逐个执行。
    onCleanup(async () => {
      await execute(database, `reassign owned by ${migrator}, ${app} to current_user`);
      await execute(database, `drop owned by ${app}`);
      await execute(database, `drop owned by ${migrator}`);
      await execute(server, `drop role ${migrator}, ${app}`);
    });

    await execute(server, `alter database ${database.DATABASE_NAME} owner to ${migrator}`);
    await execute(
      database,
      `alter default privileges for role ${migrator} grant usage on schemas to ${app}`,
    );
    await execute(
      database,
      `alter default privileges for role ${migrator} grant select, insert, update, delete on tables to ${app}`,
    );
    await execute(
      database,
      `alter default privileges for role ${migrator} grant usage on sequences to ${app}`,
    );
    await runMigrations(
      clientConfig({ ...database, DATABASE_USER: migrator, DATABASE_PASSWORD: ROLE_PASSWORD }),
    );
    return { DATABASE_USER: app, DATABASE_PASSWORD: ROLE_PASSWORD };
  })
  .override("environment", ({ appAccount }) => appAccount);

// 应用启动时检查迁移、创建初始管理员，用例中又读写用户与刷新令牌。
test("应用以只读写数据的账号启动并处理请求", async ({ app, db }) => {
  const user = await createUser(db);
  const { accessToken } = await signIn(app, user.username, TEST_PASSWORD);
  const response = await me(app, accessToken);
  expect(response.statusCode, response.body).toBe(200);
});
