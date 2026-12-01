import { randomUUID } from "node:crypto";
import {
  type ConnectConfig,
  type Connection,
  connect as connectDriver,
} from "drizzle-orm/postgres";
import { inject } from "vite-plus/test";
import { validateEnv } from "../../src/core/config/env.validation.ts";
import { type DatabaseEnvironment, connectionConfig } from "../../src/database/database.config.ts";

/** 连接一个数据库的环境变量，值与进程的环境变量一样是字符串。 */
export type DatabaseVariables = Record<keyof DatabaseEnvironment, string>;

declare module "vite-plus/test" {
  interface ProvidedContext {
    /** 全局准备启动的 PostgreSQL。其中的 `DATABASE_NAME` 是建库、删库时连接的库。 */
    databaseServer: DatabaseVariables;
  }
}

/** 全局准备迁移出的模板库。模板库禁止连接：有连接时不能以它为模板建库。 */
export const TEMPLATE_DATABASE = "app_template";

/** 连接 `database` 的驱动参数，与应用一样经 `validateEnv()` 与 `connectionConfig()` 得到。 */
export function clientConfig(database: DatabaseVariables): ConnectConfig {
  return connectionConfig(validateEnv(database));
}

/** 打开一条连到 `database` 的连接。用完调用 `end()`。 */
export function connect(database: DatabaseVariables): Promise<Connection> {
  return connectDriver(clientConfig(database));
}

/** 开一条连接执行 `statement`，执行完关闭，返回结果的各行。 */
export async function execute(
  database: DatabaseVariables,
  statement: string,
): Promise<Record<string, unknown>[]> {
  const client = await connect(database);
  try {
    return (await client.query(statement, [], { mode: "object" })).rows;
  } finally {
    await client.end();
  }
}

/**
 * 在全局准备启动的 PostgreSQL 中新建一个随机命名的库。
 *
 * @param template 复制的库，默认为执行过迁移的 {@link TEMPLATE_DATABASE}；`template1` 是空库。
 * @returns 连接新库的环境变量，与删除它的函数。删除不加 `FORCE`：仍有连接连着新库时，PostgreSQL 等待约
 *   5 秒后报错，没有关闭的连接由此暴露。
 */
export async function createTestDatabase(
  template = TEMPLATE_DATABASE,
): Promise<{ database: DatabaseVariables; drop: () => Promise<void> }> {
  const server = inject("databaseServer");
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  await execute(server, `create database ${name} template ${template}`);
  return {
    database: { ...server, DATABASE_NAME: name },
    drop: async () => {
      await execute(server, `drop database ${name}`);
    },
  };
}
