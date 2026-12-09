import { PasswordHasher } from "@nestjs/authentication";
import type { ConfigService } from "@nestjs/config";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { eq } from "drizzle-orm";
import { expect } from "vite-plus/test";

import type { EnvironmentVariables } from "#/core/config/env.validation.ts";
import { users } from "#/database/schema/users.ts";
import { ADMIN_USERNAME, InitialAdminService } from "#/modules/auth/initial-admin.service.ts";
import { UsersService } from "#/modules/users/users.service.ts";

import { TEST_PASSWORD, createUser } from "./factories/users.ts";
import { me, signIn } from "./helpers/auth.ts";
import { test } from "./helpers/test-app.ts";

// 应用启动时已创建管理员，每个用例开始前又被清理掉，用例自己调用 onApplicationBootstrap()。每个测试文件只有一个应用，
// ADMIN_PASSWORD_HASH 按用例不同时另建服务，配置换成只返回这个值的替身（服务只读这一个变量）：
// - new ConfigService() 在值为 undefined 时改读 process.env，运行测试的终端设了这个变量时，「没有设置」的用例失败；
// - 经 ConfigModule 建配置要编译测试模块，编译时 Nest 换掉全局的日志器，之后的日志不再写进 logCapture。
function initialAdmin(app: NestNodeApplication, ADMIN_PASSWORD_HASH?: string): InitialAdminService {
  const config = { get: () => ADMIN_PASSWORD_HASH } as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;
  return new InitialAdminService(app.get(UsersService), app.get(PasswordHasher), config);
}

test("用 ADMIN_PASSWORD_HASH 创建管理员，登录后不须修改密码", async ({ app, logs }) => {
  const passwordHash = await app.get(PasswordHasher).hash("Admin-Password-1");
  await initialAdmin(app, passwordHash).onApplicationBootstrap();

  expect(logs.lines.filter((line) => line.context === "InitialAdminService")).toMatchObject([
    { level: "log", message: "已创建管理员 admin，密码哈希取自 ADMIN_PASSWORD_HASH" },
  ]);
  const { accessToken } = await signIn(app, ADMIN_USERNAME, "Admin-Password-1");
  expect((await me(app, accessToken)).json()).toMatchObject({
    username: ADMIN_USERNAME,
    passwordChangeRequired: false,
  });
});

test("没有设置 ADMIN_PASSWORD_HASH 时抛出，不创建管理员", async ({ app, db }) => {
  await expect(initialAdmin(app).onApplicationBootstrap()).rejects.toThrow(
    new Error("没有管理员 admin，须设置 ADMIN_PASSWORD_HASH，用 pnpm cli hash-password 生成"),
  );
  expect(await db.$count(users)).toBe(0);
});

// 误填明文，或哈希的参数与应用的不同（如认证库升级后改了默认参数）。
test.for([
  ["明文", "Admin-Password-1"],
  ["参数不同的哈希", await new PasswordHasher({ logN: 11 }).hash("Admin-Password-1")],
] as const)("ADMIN_PASSWORD_HASH 是%s时抛出，不创建管理员", async ([, value], { app, db }) => {
  await expect(initialAdmin(app, value).onApplicationBootstrap()).rejects.toThrow(
    new Error("ADMIN_PASSWORD_HASH 不是按当前参数计算的密码哈希，用 pnpm cli hash-password 生成"),
  );
  expect(await db.$count(users)).toBe(0);
});

// 重启不重置管理员的密码；不读 ADMIN_PASSWORD_HASH，没有设置或值不是密码哈希也能启动。
test("管理员已存在时不改动", async ({ app, db, logs }) => {
  await createUser(db, { username: ADMIN_USERNAME });

  await app.get(InitialAdminService).onApplicationBootstrap();
  await initialAdmin(app).onApplicationBootstrap();
  await initialAdmin(app, "Admin-Password-1").onApplicationBootstrap();

  await expect(signIn(app, ADMIN_USERNAME, TEST_PASSWORD)).resolves.toBeDefined();
  expect(logs.lines.filter((line) => line.context === "InitialAdminService")).toEqual([]);
});

// 多个实例同时启动，都查到管理员不存在。
test("同时创建时只有一个成功，其余正常返回", async ({ app, db, logs }) => {
  const service = app.get(InitialAdminService);
  await Promise.all([service.onApplicationBootstrap(), service.onApplicationBootstrap()]);

  expect(await db.$count(users, eq(users.username, ADMIN_USERNAME))).toBe(1);
  expect(logs.lines.filter((line) => line.context === "InitialAdminService")).toHaveLength(1);
});
