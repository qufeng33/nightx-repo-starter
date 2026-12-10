import { Logger } from "@nestjs/common";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { getContainerRuntimeClient } from "testcontainers";
import type { TestProject } from "vite-plus/test/node";

import { DATABASE_POOL_MAX } from "#/database/database.config.ts";
import { runMigrations } from "#/database/migrations.ts";

import {
  type DatabaseVariables,
  RESET_POOL_MAX,
  TEMPLATE_DATABASE,
  checkResetScope,
  clientConfig,
  execute,
} from "./test-database.ts";

type PortMap = Record<string, { HostIp?: string }[]>;

// testcontainers 沿用的 Docker 类型把 HostConfig.PortBindings 声明为 any，值由 withExposedPorts() 按 Docker 的
// PortMap 写入。
function isPortMap(value: unknown): value is PortMap {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).every(
      (bindings) =>
        Array.isArray(bindings) &&
        bindings.every((binding) => typeof binding === "object" && binding !== null),
    )
  );
}

function isLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}

/**
 * 测试经回环地址连接容器时，端口只绑定 127.0.0.1 的 PostgreSQL 容器。testcontainers 的端口映射只写宿主端口，
 * Docker 按守护进程的默认地址绑定，没有配置时对所有网卡开放，测试库的固定密码就暴露在局域网中。testcontainers
 * 没有设置绑定地址的接口，这里在它文档中的生命周期回调 `beforeContainerCreated` 里补上地址。
 *
 * testcontainers 解析出的容器主机不是回环地址时（如 Docker 守护进程运行在 CI 的 Docker-in-Docker 服务中），
 * 测试经那个地址连接，端口保持 Docker 的默认绑定：只绑 127.0.0.1 时，守护进程以外的测试进程连不上。
 */
class LoopbackPostgreSqlContainer extends PostgreSqlContainer {
  protected override async beforeContainerCreated(): Promise<void> {
    const { host } = (await getContainerRuntimeClient()).info.containerRuntime;
    if (!isLoopback(host)) return;
    const portBindings: unknown = this.hostConfig.PortBindings;
    // 结构不符时直接失败，不让端口退回到对所有网卡开放。
    if (!isPortMap(portBindings)) {
      throw new Error(
        "testcontainers 写入的端口映射不是 Docker 的 PortMap 结构，无法限定为 127.0.0.1",
      );
    }
    for (const binding of Object.values(portBindings).flat()) {
      binding.HostIp = "127.0.0.1";
    }
  }
}

/**
 * 容器的连接数上限。每个工作进程同时只运行一个测试文件；连接数超过上限时，新连接被拒绝，报
 * `too many clients already`。
 *
 * 不低于 PostgreSQL 的默认值 100：共享锁表的大小与这个上限成正比，迁移与清理都在一个事务中锁住全部表与索引，
 * 上限低于默认值时，表多的库报 `out of shared memory`。
 */
function maxConnections(maxWorkers: number): number {
  // 用例与夹具直接开的连接（execute()、connect()、建库与删库），同时最多 3 条。
  const directPerFile = 3;
  const perFile = DATABASE_POOL_MAX + RESET_POOL_MAX + directPerFile;
  // 余量，给上面没有算到的连接。
  const margin = 10;
  return Math.max(100, maxWorkers * perFile + margin);
}

/**
 * 启动测试共用的 PostgreSQL 容器，迁移出 {@link TEMPLATE_DATABASE}，再以 `inject("databaseServer")` 向测试提供
 * 连接信息。模板库用源码中的迁移函数建立，不必先构建。
 *
 * @returns 全部测试结束后停止容器的函数。测试进程异常退出时，容器由 testcontainers 的 Ryuk 清理。
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  // 不输出迁移的进度日志。这里在 Vitest 的主进程中运行，没有应用设置日志输出，Nest 的 Logger 默认向终端写带颜色的
  // 文本。迁移失败时 runMigrations() 照样抛出错误。
  Logger.overrideLogger(false);
  // 版本是应用支持的最低版本，见 README 的「测试」。
  const container = await new LoopbackPostgreSqlContainer("postgres:15-alpine")
    // 测试数据用后即弃，关掉持久化以加快建库与写入，见 PostgreSQL 文档的「Non-Durable Settings」。
    .withEnvironment({ POSTGRES_INITDB_ARGS: "--no-sync" })
    .withCommand([
      "postgres",
      "-c",
      "fsync=off",
      "-c",
      "synchronous_commit=off",
      "-c",
      "full_page_writes=off",
      "-c",
      `max_connections=${maxConnections(project.config.maxWorkers)}`,
    ])
    .start();
  try {
    const server: DatabaseVariables = {
      DATABASE_HOST: container.getHost(),
      DATABASE_PORT: String(container.getPort()),
      DATABASE_USER: container.getUsername(),
      DATABASE_PASSWORD: container.getPassword(),
      DATABASE_NAME: container.getDatabase(),
      DATABASE_SSL: "disable",
    };
    await execute(server, `create database ${TEMPLATE_DATABASE}`);
    await runMigrations(clientConfig({ ...server, DATABASE_NAME: TEMPLATE_DATABASE }));
    // 各测试库都复制自模板库，清理范围与表结构在这里检查一次，不通过时全部测试不运行。
    await checkResetScope({ ...server, DATABASE_NAME: TEMPLATE_DATABASE });
    await execute(server, `alter database ${TEMPLATE_DATABASE} allow_connections false`);
    project.provide("databaseServer", server);
  } catch (error) {
    await container.stop();
    throw error;
  }
  return async () => {
    await container.stop();
  };
}
