import { randomUUID } from "node:crypto";

import type { RefreshTokenRecord, RefreshTokenStore } from "@nestjs/authentication";
import {
  type AuthenticationStoreContractOptions,
  authenticationStoreContract,
} from "@nestjs/authentication/testing";
import { assert, expect } from "vite-plus/test";

import type { Database } from "#/database/database.ts";
import { users } from "#/database/schema/users.ts";
import { AuthStore } from "#/modules/auth/auth.store.ts";

import { createUser } from "./factories/users.ts";
import { test as baseTest } from "./helpers/test-app.ts";

const CONTRACT_USER_PREFIX = "user-";

function toUserId(contractUserId: string): string {
  if (!contractUserId.startsWith(CONTRACT_USER_PREFIX)) {
    throw new Error(`契约用例的用户 id 不是 user-<uuid> 的形式：${contractUserId}`);
  }
  return contractUserId.slice(CONTRACT_USER_PREFIX.length);
}

function toContractRecord(record: RefreshTokenRecord): RefreshTokenRecord {
  return { ...record, userId: CONTRACT_USER_PREFIX + record.userId };
}

// 契约用例的用户 id 形如 `user-<uuid>`，不在 users 表中；refresh_tokens.user_id 是引用 users 的 uuid 列。用例经这层
// 转换调用存储：传入的用户 id 去掉前缀，保存令牌前补建这个用户，读出的记录补回前缀。
function contractView(store: AuthStore, db: Database): RefreshTokenStore {
  return {
    async getRefreshToken(id) {
      const record = await store.getRefreshToken(id);
      return record && toContractRecord(record);
    },
    async saveRefreshToken(record) {
      const userId = toUserId(record.userId);
      await db
        .insert(users)
        .values({ id: userId, username: record.userId, passwordHash: "契约用例的用户" })
        .onConflictDoNothing();
      await store.saveRefreshToken({ ...record, userId });
    },
    markRefreshTokenUsed: (id, at) => store.markRefreshTokenUsed(id, at),
    revokeRefreshTokenFamily: (familyId) => store.revokeRefreshTokenFamily(familyId),
    isRefreshTokenFamilyRevoked: (familyId) => store.isRefreshTokenFamilyRevoked(familyId),
    revokeUserRefreshTokens: (userId) => store.revokeUserRefreshTokens(toUserId(userId)),
  };
}

// 存储取自应用，连接池同部署时的配置，并发用例的调用经不同的连接竞争。
const test = baseTest.extend("refreshTokenStore", ({ app, db }) =>
  contractView(app.get(AuthStore), db),
);

const contractOptions = {
  contracts: ["refreshTokens"],
  concurrent: true,
} satisfies AuthenticationStoreContractOptions;

// 契约用例生成时就绑定了取得存储的工厂，而存储来自夹具：收集时只取用例名，每个用例重新生成契约用例，运行同名的一条。
const names = authenticationStoreContract(() => {
  throw new Error("收集用例名时不运行契约用例");
}, contractOptions).map(({ name }) => name);

// run() 用 node:assert 断言，不满足契约时以断言错误拒绝。经 expect 等待它：test.expect.requireAssertions 不计入
// node:assert 的断言，直接 await 时用例因没有断言而失败。
test.for(names)("满足刷新令牌存储契约：%s", async (name, { refreshTokenStore }) => {
  const contractCase = authenticationStoreContract(
    () => ({ refreshTokens: refreshTokenStore }),
    contractOptions,
  ).find((candidate) => candidate.name === name);
  assert.isDefined(contractCase, "按用例名找到契约用例");

  await expect(contractCase.run()).resolves.toBeUndefined();
});

// 契约用例不检查清理。令牌族未到期时，用过的、自己已过期的令牌也要留着，用来发现再次出现的刷新令牌。
test("保存令牌时删除令牌族已到期的令牌，未到期的令牌族保留", async ({ app, db }) => {
  const store = app.get(AuthStore);
  const { id: userId } = await createUser(db);
  const now = Date.parse("2026-01-01T00:00:00Z");
  const token = (
    createdAt: number,
    expiresAt: number,
    familyExpiresAt: number,
    usedAt?: number,
  ) => ({
    id: randomUUID(),
    familyId: randomUUID(),
    userId,
    createdAt: new Date(createdAt),
    expiresAt: new Date(expiresAt),
    familyExpiresAt: new Date(familyExpiresAt),
    ...(usedAt !== undefined && { usedAt: new Date(usedAt) }),
  });
  const expired = token(now - 2000, now - 1000, now - 1000);
  const used = token(now - 2000, now - 500, now + 1000, now - 1000);
  await store.saveRefreshToken(expired);
  await store.saveRefreshToken(used);

  await store.saveRefreshToken(token(now, now + 500, now + 1000));

  expect(await store.getRefreshToken(expired.id)).toBeUndefined();
  expect(await store.getRefreshToken(used.id)).toEqual(used);
});
