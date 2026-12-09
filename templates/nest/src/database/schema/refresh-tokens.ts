import { boolean, index, jsonb, snakeCase, text, uuid } from "drizzle-orm/pg-core";

import { timestamptz } from "#/database/columns.ts";

import { users } from "./users.ts";

/**
 * 刷新令牌，由认证库经 `AuthStore` 读写。列同 Nest 文档 Authentication 中 `DrizzleAuthenticationStore` 的
 * `refresh_tokens` 表，`id` 是刷新令牌的 SHA-256，令牌本身不保存。`userId` 与文档不同：文档是没有外键的文本列，这里是
 * 引用 `users.id` 的 uuid 列，删除用户时一并删除其刷新令牌。
 */
export const refreshTokens = snakeCase.table(
  "refresh_tokens",
  {
    id: text().primaryKey(),
    familyId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamptz().notNull(),
    expiresAt: timestamptz().notNull(),
    familyExpiresAt: timestamptz().notNull(),
    usedAt: timestamptz(),
    // 令牌族中任一令牌被吊销即整族被吊销：吊销之后才保存的后继令牌也算在内。
    revoked: boolean().notNull().default(false),
    claims: jsonb().$type<Record<string, unknown>>(),
  },
  (table) => [
    index().on(table.familyId),
    index().on(table.userId),
    index().on(table.familyExpiresAt),
  ],
);
