import { boolean, integer, snakeCase, text } from "drizzle-orm/pg-core";

import { id, timestamps } from "#/database/columns.ts";

/** 用户。 */
export const users = snakeCase.table("users", {
  id: id(),
  username: text().notNull().unique(),
  passwordHash: text().notNull(),
  // 为真时用户须先修改密码，其他接口拒绝其请求，见 `PasswordChangeGuard`；修改密码时置为假。
  passwordChangeRequired: boolean().notNull().default(false),
  // 签发令牌时写进令牌族的声明，认证访问令牌与刷新时都与这一列比较；递增后，此前签发的令牌都不能再用，见
  // `AuthService`。
  sessionVersion: integer().notNull().default(0),
  ...timestamps(),
});

/**
 * 随用户读出的列，即 {@link User} 的字段。只列出可以在模块间传递与写入日志的列，不含密码哈希：密码哈希只由
 * `UsersRepository` 校验密码的方法读取。新加的列要随用户读出时加在这里。
 */
export const userColumns = {
  id: users.id,
  username: users.username,
  passwordChangeRequired: users.passwordChangeRequired,
  sessionVersion: users.sessionVersion,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

/** 用户，即 {@link userColumns} 中的列。 */
export type User = Pick<typeof users.$inferSelect, keyof typeof userColumns>;
