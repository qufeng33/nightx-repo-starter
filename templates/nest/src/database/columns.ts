import { timestamp, uuid } from "drizzle-orm/pg-core";
import { v7 } from "uuid";

// 各表共用的列由这些函数生成，每次调用返回新的列构造器，同 Nest 文档 Authentication 中会话表的 `at()`。不在表之间
// 共用一个构造器（如 Drizzle 文档「Advanced」中的 `timestamps` 常量）：构造器可变，构建表时写入列名，后用它的表
// 沿用先构建的表写入的列名；在一张表中链式调用也会改动其他表的这一列。

/**
 * UUID v7 主键，插入时由应用生成。用 uuid 库的 `v7`：同一进程中按生成顺序递增，同一毫秒内也是，见 README 的
 * 「请求上下文与追踪 id」。列没有数据库默认值，不经 Drizzle 插入时要提供 `id`。
 */
export function id() {
  return uuid()
    .primaryKey()
    .$defaultFn(() => v7());
}

/** 带时区的时间列，读写 `Date`。 */
export function timestamptz() {
  return timestamp({ withTimezone: true });
}

/**
 * 创建与更新时间，由应用取值：经 Drizzle 插入时两列都取当前时间，经 Drizzle 更新时 `updatedAt` 取当前时间。两列
 * 没有数据库默认值，手写 SQL 写入时要自己提供。
 */
export function timestamps() {
  return {
    createdAt: timestamptz()
      .notNull()
      .$defaultFn(() => new Date()),
    // 没有默认值的列，Drizzle 插入时也取 $onUpdate 的值。
    updatedAt: timestamptz()
      .notNull()
      .$onUpdate(() => new Date()),
  };
}
