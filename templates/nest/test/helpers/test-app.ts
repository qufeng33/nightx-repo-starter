import { randomBytes, randomUUID } from "node:crypto";

import { PasswordHasher } from "@nestjs/authentication";
import type { Type } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { getDrizzleToken } from "@nestjs/drizzle";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { ClsService } from "nestjs-cls";
import { PARAMS_PROVIDER_TOKEN } from "nestjs-pino";
import { test as baseTest } from "vite-plus/test";

import { AppModule } from "#/app.module.ts";
import { nodeAdapterOptions, setupApplication } from "#/app.setup.ts";
import { type EnvironmentVariables, validateEnv } from "#/core/config/env.validation.ts";
import { createLoggerOptions } from "#/core/logging/logging.config.ts";
import type { Database } from "#/database/database.ts";

import { LogCapture, LogView } from "./log-capture.ts";
import { testPasswordHasher } from "./password-hasher.ts";
import { type DatabaseVariables, TEMPLATE_DATABASE, createTestDatabase } from "./test-database.ts";

/**
 * 测试应用默认的环境变量，连接数据库的除外。`JWT_SECRET` 随机生成；应用启动时没有管理员就要读
 * `ADMIN_PASSWORD_HASH`，默认给一个按 {@link testPasswordHasher} 的参数计算的哈希，密码随机，用例不以它登录。
 */
const defaultEnvironment = {
  JWT_SECRET: randomBytes(32).toString("base64"),
  ADMIN_PASSWORD_HASH: await testPasswordHasher.hash(randomUUID()),
};

/**
 * 创建并初始化测试应用，与 `main.ts` 走同一套设置，只是不监听端口（用 `app.inject()` 发请求），日志写进
 * `logCapture`。参数同 `test` 的同名夹具。用完调用 `close()`。用例一般用 `test` 的 `app` 夹具；要断言应用初始化失败
 * 时直接调用。
 *
 * @throws 应用初始化失败时抛出。`app.init()` 出错时先关闭应用，释放已创建的资源；编译模块时出错（如 provider 的
 * 工厂抛出），Nest 不返回模块，其中已创建的资源无从释放。
 */
export async function createTestApp({
  logCapture,
  database,
  environment,
  controllers,
}: {
  logCapture: LogCapture;
  database: DatabaseVariables;
  environment: NodeJS.ProcessEnv;
  controllers: Type[];
}): Promise<NestNodeApplication> {
  // 与 main.ts 用同一个校验函数，但配置只来自 database 与 environment：经 load 传入，不取自也不写入进程的
  // 环境变量。
  const rootModule = AppModule.forRoot({
    ignoreEnvFile: true,
    skipProcessEnv: true,
    load: [() => validateEnv({ ...database, ...defaultEnvironment, ...environment })],
  });
  // 与 app.module.ts 用同一个工厂函数，级别同样取自配置，只是日志写进 logCapture。
  const moduleRef = await Test.createTestingModule({ imports: [rootModule], controllers })
    .overrideProvider(PARAMS_PROVIDER_TOKEN)
    .useFactory({
      factory: (config: ConfigService<EnvironmentVariables, true>, cls: ClsService) =>
        createLoggerOptions(config, cls, logCapture),
      inject: [ConfigService, ClsService],
    })
    .overrideProvider(PasswordHasher)
    .useValue(testPasswordHasher)
    .compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(
    new NodeAdapter(nodeAdapterOptions),
  );
  try {
    setupApplication(app);
    await app.init();
  } catch (error) {
    await app.close();
    throw error;
  }
  return app;
}

/**
 * 请求测试用的 `test`。每个用例开始前清理本文件的测试库，用例从空的业务表开始。应用由 {@link createTestApp} 创建，
 * 配置只来自 `database` 与 `environment`。
 *
 * 每个测试文件在模块顶层用 `test.override()` 改 `environment`、`controllers` 或 `template`，文件中的用例共用
 * 一个应用与一个数据库，全部结束后关闭：nestjs-pino 在模块级只保留一个 pino-http 实例，同一进程里的第二个应用
 * 仍把请求日志写进第一个应用的 `logCapture`；靠 Vitest 默认的按文件隔离，不同文件的应用才不会串用。
 */
export const test = baseTest
  // 应用经 pino 写出的日志，包括初始化时的。用例中断言日志用 logs。
  .extend("logCapture", { scope: "file" }, () => new LogCapture())
  // 应用的环境变量，默认为空；连接数据库的变量由 database 夹具提供，其余的默认值见 defaultEnvironment，都可在这里覆盖。
  .extend("environment", { scope: "file" }, {} as NodeJS.ProcessEnv)
  // 只供测试的控制器，与 AppModule 一同注册。
  .extend("controllers", { scope: "file" }, [] as Type[])
  // testDatabase 复制的库，默认是执行过迁移的模板库。template1 是空库，应用启动前要先执行迁移，见
  // database-privileges.test.ts。
  .extend("template", { scope: "file" }, TEMPLATE_DATABASE)
  .extend("testDatabase", { scope: "file" }, async ({ template }, { onCleanup }) => {
    const testDatabase = await createTestDatabase(template);
    // 应用关闭之后才删除。
    onCleanup(testDatabase.drop);
    return testDatabase;
  })
  // 连接本文件测试库的环境变量。
  .extend("database", { scope: "file" }, ({ testDatabase }) => testDatabase.database)
  .extend(
    "app",
    { scope: "file" },
    async ({ logCapture, database, environment, controllers }, { onCleanup }) => {
      // 夹具抛出错误时 Vitest 不执行这个夹具的 onCleanup，app.init() 失败时由 createTestApp() 关闭应用。
      const app = await createTestApp({ logCapture, database, environment, controllers });
      onCleanup(() => app.close());
      return app;
    },
  )
  // 应用注入的数据库，用来在用例中准备与查询数据。
  .extend("db", { scope: "file" }, ({ app }) => app.get<Database>(getDrizzleToken()))
  // 每个用例开始前清理测试库，早于所有 beforeEach：自动夹具在第一个 beforeEach 执行前解析。依赖 app：应用先初始化
  // （如创建初始管理员）再清理，每个用例的起点相同。清理失败时用例失败。
  .extend("resetDatabase", { auto: true }, async ({ app: _app, testDatabase }) => {
    await testDatabase.reset();
  })
  // 从本用例准备 logs 时起写出的日志。依赖 app，所以不含应用初始化时的；只取 logs 的用例也要先初始化应用，
  // new Logger() 的日志才写进 logCapture。
  .extend("logs", ({ app: _app, logCapture }) => new LogView(logCapture));
