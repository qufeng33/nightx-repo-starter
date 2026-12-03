import type { ConfigService } from "@nestjs/config";
import { type ConnectConfig, drizzle } from "drizzle-orm/postgres";

import type { EnvironmentVariables } from "#/core/config/env.validation.ts";

import { runMigrations } from "./migrations.ts";
import { relations } from "./relations.ts";

/** 连接数据库用到的环境变量。 */
export type DatabaseEnvironment = Pick<
  EnvironmentVariables,
  | "DATABASE_HOST"
  | "DATABASE_PORT"
  | "DATABASE_USER"
  | "DATABASE_PASSWORD"
  | "DATABASE_NAME"
  | "DATABASE_SSL"
>;

/**
 * 应用连接池的连接数上限。与驱动的默认值相同，写明是因为测试按它设置 PostgreSQL 的连接数上限。
 */
export const DATABASE_POOL_MAX = 10;

/**
 * 驱动的连接参数，应用的连接池、迁移与测试都用它。每一项都显式传入：驱动遇到没传的 host、port、user、password、
 * database 会改读 `PGHOST` 等环境变量。
 */
export function connectionConfig(env: DatabaseEnvironment): ConnectConfig {
  return {
    host: env.DATABASE_HOST,
    port: env.DATABASE_PORT,
    user: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
    database: env.DATABASE_NAME,
    // 驱动直接接受 DATABASE_SSL 的四个取值，语义同 libpq 的 sslmode。
    ssl: env.DATABASE_SSL,
    // 会话时区固定为 UTC，不随数据库服务器的设置变化。写在启动参数中，RESET ALL 之后仍然生效。
    options: "-c TimeZone=UTC",
    // 建立连接最多 30 秒，超时报错。与驱动的默认值相同，写明是因为这个时限是模板的约定。
    connectTimeout: 30_000,
    // 事务中空闲超过 60 秒时，服务器终止这条连接，事务回滚：卡在事务中的代码不会一直占着锁与连接，迁移在事务
    // 中途卡住时咨询锁也随会话释放。应用收到的错误只有 connection is closed，原因记在服务器的日志中。
    idleInTransactionSessionTimeout: 60_000,
  };
}

/**
 * `DrizzleModule.forRootAsync()` 的 `useFactory`：先执行尚未执行的迁移，再交给模块创建连接池。迁移失败时应用
 * 启动失败，连接池尚未创建。连接池由模块在 `onApplicationShutdown()` 中关闭，晚于停机时的等待。
 */
export async function createDrizzleOptions(config: ConfigService<EnvironmentVariables, true>) {
  const connection = connectionConfig({
    DATABASE_HOST: config.get("DATABASE_HOST", { infer: true }),
    DATABASE_PORT: config.get("DATABASE_PORT", { infer: true }),
    DATABASE_USER: config.get("DATABASE_USER", { infer: true }),
    DATABASE_PASSWORD: config.get("DATABASE_PASSWORD", { infer: true }),
    DATABASE_NAME: config.get("DATABASE_NAME", { infer: true }),
    DATABASE_SSL: config.get("DATABASE_SSL", { infer: true }),
  });
  await runMigrations(connection);
  return {
    drizzle,
    connection: {
      ...connection,
      max: DATABASE_POOL_MAX,
      // 在连接池中等待空闲连接最多 30 秒，超时报错。与驱动的默认值相同，写明的理由同 connectTimeout。
      acquireTimeoutMillis: 30_000,
      // 空闲 60 秒的连接关闭（驱动默认不关闭）：驱动不开 TCP keepalive，防火墙或 NAT 悄悄丢掉的空闲连接，
      // 取出后要等 TCP 超时才失败。
      idleTimeoutMillis: 60_000,
    },
    relations,
  };
}
