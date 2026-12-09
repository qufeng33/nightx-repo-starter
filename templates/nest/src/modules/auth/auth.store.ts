import {
  AuthenticationStorage,
  type RefreshTokenRecord,
  type RefreshTokenStore,
} from "@nestjs/authentication";
import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { type SQL, and, eq, inArray, isNull, lte } from "drizzle-orm";

import type { Database } from "#/database/database.ts";
import { refreshTokens } from "#/database/schema/refresh-tokens.ts";

/**
 * 认证库的存储，同 Nest 文档 Authentication 的 `DrizzleAuthenticationStore`：应用用到的存储契约都由这个类实现，在构造
 * 函数中向认证库登记。这里只有刷新令牌，读写 {@link refreshTokens} 表，写法同文档中的刷新令牌部分；各方法要满足的规则
 * 见 {@link RefreshTokenStore} 的文档注释，由库的契约测试检查。
 *
 * 直接注入 `db`，每次读写各自提交，不加入调用方的事务，同文档的存储契约：认证状态从不作为业务事务的一部分写入。在
 * `db.transaction()` 的回调中调用认证库会被驱动的 `txGuard` 拒绝，见 README 的「数据库」。
 */
@Injectable()
export class AuthStore implements RefreshTokenStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ refreshTokens: this });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const [row] = await this.db.select().from(refreshTokens).where(eq(refreshTokens.id, id));
    if (!row) {
      return undefined;
    }
    // `revoked` 不在记录中，由 isRefreshTokenFamilyRevoked() 读取。
    const { revoked: _, ...token } = row;
    return withoutNulls(token);
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.db.insert(refreshTokens).values(record);
    // 删除整族已过期的令牌，不另设定时清理。按 id 的顺序加锁，同吊销：否则与吊销同一个已过期的令牌族时可能死锁。
    const expired = this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(lte(refreshTokens.familyExpiresAt, record.createdAt))
      .orderBy(refreshTokens.id)
      .for("update");
    await this.db.delete(refreshTokens).where(inArray(refreshTokens.id, expired));
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    // 一条带条件的语句：同一令牌的两次刷新只有一次更新这一行。
    const updated = await this.db
      .update(refreshTokens)
      .set({ usedAt: at })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.usedAt)))
      .returning({ id: refreshTokens.id });
    return updated.length > 0;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.revoke(eq(refreshTokens.familyId, familyId));
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const revoked = await this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(and(eq(refreshTokens.familyId, familyId), eq(refreshTokens.revoked, true)))
      .limit(1);
    return revoked.length > 0;
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.revoke(eq(refreshTokens.userId, userId));
  }

  /**
   * 吊销 `rows` 选中的令牌，先按 id 的顺序锁住这些行。重复使用的令牌被并发刷新时，每个请求都吊销整族；两条多行的
   * UPDATE 以不同的顺序锁同一批行会死锁，输掉的请求返回 500 而不是 401。
   */
  private async revoke(rows: SQL): Promise<void> {
    const locked = this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(rows)
      .orderBy(refreshTokens.id)
      .for("update");
    await this.db
      .update(refreshTokens)
      .set({ revoked: true })
      .where(inArray(refreshTokens.id, locked));
  }
}

/** 去掉值为 NULL 的列：认证库的记录用缺省表示没有值的可选字段，不用 null。 */
type WithoutNulls<T> = { [K in keyof T as null extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as null extends T[K] ? K : never]?: Exclude<T[K], null>;
};

function withoutNulls<T extends object>(row: T): WithoutNulls<T> {
  return Object.fromEntries(
    Object.entries(row).filter(([, value]) => value !== null),
  ) as WithoutNulls<T>;
}
