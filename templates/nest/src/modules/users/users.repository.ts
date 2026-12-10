import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { type SQL, eq, sql } from "drizzle-orm";

import type { Database } from "#/database/database.ts";
import { type User, userColumns, users } from "#/database/schema/users.ts";

/** 用户与校验密码用的哈希。 */
export interface UserCredentials {
  user: User;
  passwordHash: string;
}

/** 创建用户时写入的列。 */
export type CreateUserValues = Pick<
  typeof users.$inferInsert,
  "username" | "passwordHash" | "passwordChangeRequired"
>;

/**
 * `users` 表的读写，只在 users 模块中使用，其他模块经 `UsersService` 调用。各方法的行为见 `UsersService` 中的同名
 * 方法。
 */
@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async create(values: CreateUserValues): Promise<User | undefined> {
    const [user] = await this.db
      .insert(users)
      .values(values)
      .onConflictDoNothing({ target: users.username })
      .returning(userColumns);
    return user;
  }

  async findOne(id: string): Promise<User | undefined> {
    const [user] = await this.db.select(userColumns).from(users).where(eq(users.id, id));
    return user;
  }

  findCredentials(id: string): Promise<UserCredentials | undefined> {
    return this.selectCredentials(eq(users.id, id));
  }

  findCredentialsByUsername(username: string): Promise<UserCredentials | undefined> {
    return this.selectCredentials(eq(users.username, username));
  }

  async existsByUsername(username: string): Promise<boolean> {
    return (await this.db.$count(users, eq(users.username, username))) > 0;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, id));
  }

  changePassword(id: string, passwordHash: string): Promise<User | undefined> {
    return this.replacePassword(eq(users.id, id), { passwordHash, passwordChangeRequired: false });
  }

  resetPassword(username: string, passwordHash: string): Promise<User | undefined> {
    return this.replacePassword(eq(users.username, username), {
      passwordHash,
      passwordChangeRequired: true,
    });
  }

  // 换成新密码的写入都经这里：新的哈希与递增的会话版本在同一条语句中写入，此前签发的令牌随之失效。
  private async replacePassword(
    where: SQL,
    values: { passwordHash: string; passwordChangeRequired: boolean },
  ): Promise<User | undefined> {
    const [user] = await this.db
      .update(users)
      .set({ ...values, sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(where)
      .returning(userColumns);
    return user;
  }

  private async selectCredentials(where: SQL): Promise<UserCredentials | undefined> {
    const [row] = await this.db
      .select({ user: userColumns, passwordHash: users.passwordHash })
      .from(users)
      .where(where);
    return row;
  }
}
