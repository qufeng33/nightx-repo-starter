import { randomBytes } from "node:crypto";

import { PasswordHasher, type TokenPair } from "@nestjs/authentication";
import { Controller, Get, NotFoundException } from "@nestjs/common";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { eq } from "drizzle-orm";
import { describe, expect } from "vite-plus/test";

import { refreshTokens } from "#/database/schema/refresh-tokens.ts";
import { users } from "#/database/schema/users.ts";
import { CredentialsService } from "#/modules/auth/credentials.service.ts";
import { AllowBeforePasswordChange } from "#/modules/auth/password-change.guard.ts";

import { TEST_PASSWORD, createUser } from "./factories/users.ts";
import { bearer, me, requestToken, signIn } from "./helpers/auth.ts";
import { test } from "./helpers/test-app.ts";

// 没有标注的路由，检查默认要求登录与须先修改密码时的拒绝。
@Controller("fixture")
class FixtureController {
  @Get()
  get(): string {
    return "ok";
  }
}

test.override("controllers", [FixtureController]);

const NEW_PASSWORD = "New-Password-2";

function refresh(app: NestNodeApplication, refreshToken: string) {
  return app.inject({ method: "POST", url: "/api/auth/token/refresh", payload: { refreshToken } });
}

function revoke(app: NestNodeApplication, refreshToken: string) {
  return app.inject({ method: "POST", url: "/api/auth/token/revoke", payload: { refreshToken } });
}

function changePassword(
  app: NestNodeApplication,
  accessToken: string,
  body: { currentPassword: string; newPassword: string },
) {
  return app.inject({
    method: "POST",
    url: "/api/me/password",
    headers: bearer(accessToken),
    payload: body,
  });
}

function fixture(app: NestNodeApplication, accessToken: string) {
  return app.inject({ method: "GET", url: "/api/fixture", headers: bearer(accessToken) });
}

describe("登录", () => {
  test("用户名与密码正确时返回令牌，expiresIn 为 900 秒", async ({ app, db }) => {
    const user = await createUser(db);
    const response = await requestToken(app, user.username, TEST_PASSWORD);

    expect(response.statusCode, response.body).toBe(200);
    const tokens = response.json<TokenPair>();
    expect(tokens).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      expiresIn: 900,
    });
    // 刷新令牌存在数据库中。认证库没有登记的存储时把它存在进程内存中，只在 NODE_ENV=production 时拒绝启动。
    expect(await db.$count(refreshTokens, eq(refreshTokens.userId, user.id))).toBe(1);
    // 返回的用户只有结构中的字段：控制器返回的 User 还有会话版本与时间戳。
    const current = await me(app, tokens.accessToken);
    expect(current.statusCode, current.body).toBe(200);
    expect(current.json()).toEqual({
      id: user.id,
      username: user.username,
      passwordChangeRequired: false,
    });
  });

  // 两种情况的响应相同，不透露用户名是否存在。
  test.for([
    ["密码错误", "user-sign-in", "Wrong-Password-1"],
    ["用户不存在", "missing", TEST_PASSWORD],
  ] as const)("%s时返回 401", async ([, username, password], { app, db }) => {
    await createUser(db, { username: "user-sign-in" });
    const response = await requestToken(app, username, password);

    expect(response.statusCode, response.body).toBe(401);
    expect(response.json()).toMatchObject({ message: "用户名或密码错误" });
  });

  test("密码为空时返回 400", async ({ app }) => {
    const response = await requestToken(app, "user", "");

    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ message: ["password: 密码不能为空"] });
  });

  // 调高哈希的参数后，已有的哈希只能在用户登录、提交密码时按新参数重新计算。
  test("密码哈希的参数与当前设置不同时，登录后按当前参数重新计算", async ({ app, db }) => {
    const passwordHasher = app.get(PasswordHasher);
    const passwordHash = await new PasswordHasher({ logN: 10, r: 4 }).hash(TEST_PASSWORD);
    expect(passwordHasher.needsRehash(passwordHash)).toBe(true);
    const user = await createUser(db, { passwordHash });
    await signIn(app, user.username, TEST_PASSWORD);

    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id));
    expect(passwordHasher.needsRehash(row?.passwordHash ?? "")).toBe(false);
    await expect(signIn(app, user.username, TEST_PASSWORD)).resolves.toBeDefined();
  });
});

describe("当前用户", () => {
  // 其他用例都带着令牌请求这两个接口，误标为可选登录（`@Authenticate({ optional: true })`）时发现不了。
  test.for([
    ["GET", "/api/me"],
    ["POST", "/api/me/password"],
  ] as const)("没有访问令牌时 %s %s 返回 401", async ([method, url], { app }) => {
    const response = await app.inject({ method, url });
    expect(response.statusCode, response.body).toBe(401);
  });

  test("没有标注的路由要求登录", async ({ app, db }) => {
    const anonymous = await app.inject({ method: "GET", url: "/api/fixture" });
    expect(anonymous.statusCode, anonymous.body).toBe(401);

    const { accessToken } = await signIn(app, (await createUser(db)).username, TEST_PASSWORD);
    const signedIn = await fixture(app, accessToken);
    expect(signedIn.statusCode, signedIn.body).toBe(200);
  });
});

describe("刷新与吊销", () => {
  test("刷新后返回新的令牌；用过的刷新令牌再用时返回 401，整个令牌族吊销", async ({ app, db }) => {
    const user = await createUser(db);
    const tokens = await signIn(app, user.username, TEST_PASSWORD);

    const response = await refresh(app, tokens.refreshToken);
    expect(response.statusCode, response.body).toBe(200);
    const next = response.json<TokenPair>();
    expect(next.refreshToken).not.toBe(tokens.refreshToken);
    // 刷新出的访问令牌带着登录时的会话版本，能通过认证。
    expect((await me(app, next.accessToken)).json()).toMatchObject({ id: user.id });

    expect((await refresh(app, tokens.refreshToken)).statusCode).toBe(401);
    expect((await refresh(app, next.refreshToken)).statusCode).toBe(401);
  });

  test("吊销后返回 204，刷新令牌不能再用", async ({ app, db }) => {
    const tokens = await signIn(app, (await createUser(db)).username, TEST_PASSWORD);

    const response = await revoke(app, tokens.refreshToken);
    expect(response.statusCode, response.body).toBe(204);
    expect((await refresh(app, tokens.refreshToken)).statusCode).toBe(401);
  });

  // 认证库对格式不对的令牌不查库就返回，这里用格式正确的随机令牌。
  test("吊销未知的刷新令牌同样返回 204", async ({ app }) => {
    const response = await revoke(app, randomBytes(32).toString("base64url"));
    expect(response.statusCode, response.body).toBe(204);
  });
});

describe("修改密码", () => {
  test("修改后返回新的令牌，此前签发的令牌与旧密码全部失效", async ({ app, db }) => {
    const user = await createUser(db);
    const current = await signIn(app, user.username, TEST_PASSWORD);
    const other = await signIn(app, user.username, TEST_PASSWORD);

    const response = await changePassword(app, current.accessToken, {
      currentPassword: TEST_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(response.statusCode, response.body).toBe(200);
    const next = response.json<TokenPair>();

    expect((await me(app, next.accessToken)).statusCode).toBe(200);
    // 访问令牌在下一个请求失效，不等到过期；刷新令牌也不能再用。
    for (const tokens of [current, other]) {
      expect((await me(app, tokens.accessToken)).statusCode).toBe(401);
      expect((await refresh(app, tokens.refreshToken)).statusCode).toBe(401);
    }
    expect((await refresh(app, next.refreshToken)).statusCode).toBe(200);
    expect((await requestToken(app, user.username, TEST_PASSWORD)).statusCode).toBe(401);
    await expect(signIn(app, user.username, NEW_PASSWORD)).resolves.toBeDefined();
  });

  test("当前密码错误时返回 400，密码不变", async ({ app, db }) => {
    const user = await createUser(db);
    const { accessToken } = await signIn(app, user.username, TEST_PASSWORD);

    const response = await changePassword(app, accessToken, {
      currentPassword: "Wrong-Password-1",
      newPassword: NEW_PASSWORD,
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ message: "当前密码错误" });
    await expect(signIn(app, user.username, TEST_PASSWORD)).resolves.toBeDefined();
  });

  // 各条规则见 src/modules/auth/auth.schemas.test.ts，这里只检查请求体经过它校验。
  test("新密码不符合规则时返回 400，message 带字段名", async ({ app, db }) => {
    const { accessToken } = await signIn(app, (await createUser(db)).username, TEST_PASSWORD);
    const response = await changePassword(app, accessToken, {
      currentPassword: TEST_PASSWORD,
      newPassword: "short",
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({
      message: expect.arrayContaining(["newPassword: 密码至少 10 位"]),
    });
  });
});

describe("重置密码", () => {
  test("返回新密码，以它登录后须先修改；此前签发的令牌失效，其他用户不受影响", async ({
    app,
    db,
  }) => {
    const user = await createUser(db);
    const other = await createUser(db);
    const before = await signIn(app, user.username, TEST_PASSWORD);
    const otherBefore = await signIn(app, other.username, TEST_PASSWORD);

    const password = await app.get(CredentialsService).resetPassword(user.username);

    expect((await me(app, before.accessToken)).statusCode).toBe(401);
    const after = await signIn(app, user.username, password);
    expect((await me(app, after.accessToken)).json()).toMatchObject({
      id: user.id,
      passwordChangeRequired: true,
    });
    expect((await me(app, otherBefore.accessToken)).json()).toMatchObject({
      id: other.id,
      passwordChangeRequired: false,
    });
  });

  test("没有这个用户时抛出 NotFoundException，不返回新密码", async ({ app }) => {
    await expect(app.get(CredentialsService).resetPassword("nobody")).rejects.toThrow(
      NotFoundException,
    );
  });
});

// 放行标注只能标在处理方法上，不能用作类的装饰器，见 README 的「登录与令牌」中「须先修改密码」一条。
// @ts-expect-error -- 标在控制器上
AllowBeforePasswordChange() satisfies ClassDecorator;

describe("须先修改密码", () => {
  test("修改密码之前其他路由返回 403，修改之后放行", async ({ app, db }) => {
    const user = await createUser(db, { passwordChangeRequired: true });
    const { accessToken } = await signIn(app, user.username, TEST_PASSWORD);

    const blocked = await fixture(app, accessToken);
    expect(blocked.statusCode, blocked.body).toBe(403);
    expect(blocked.json()).toMatchObject({ errorCode: "password_change_required" });
    expect((await me(app, accessToken)).json()).toMatchObject({
      id: user.id,
      passwordChangeRequired: true,
    });

    const changed = await changePassword(app, accessToken, {
      currentPassword: TEST_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(changed.statusCode, changed.body).toBe(200);
    const next = changed.json<TokenPair>();
    const allowed = await fixture(app, next.accessToken);
    expect(allowed.statusCode, allowed.body).toBe(200);
    expect((await me(app, next.accessToken)).json()).toMatchObject({
      passwordChangeRequired: false,
    });
  });
});
