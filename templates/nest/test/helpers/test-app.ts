import type { Type } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { ClsService } from "nestjs-cls";
import { PARAMS_PROVIDER_TOKEN } from "nestjs-pino";
import { test as baseTest } from "vite-plus/test";

import { AppModule } from "#/app.module.ts";
import { nodeAdapterOptions, setupApplication } from "#/app.setup.ts";
import { type EnvironmentVariables, validateEnv } from "#/core/config/env.validation.ts";
import { createLoggerParams } from "#/core/logging/logging.config.ts";

import { LogCapture, LogView } from "./log-capture.ts";
import { TEMPLATE_DATABASE, createTestDatabase } from "./test-database.ts";

/**
 * 带 `app`、`logs` 与 `database` 三个夹具的 `test`。应用的配置只来自 `database` 与 `environment`，与
 * `main.ts` 走同一套设置，只是不监听端口（用 `app.inject()` 发请求），日志写进 `logCapture`。
 *
 * 每个测试文件在模块顶层用 `test.override()` 改 `environment`、`controllers` 或 `template`，文件中的用例共用
 * 一个应用与一个数据库，全部结束后关闭：nestjs-pino 在模块级只保留一个 pino-http 实例，同一进程里的第二个应用
 * 仍把请求日志写进第一个应用的 `logCapture`；靠 Vitest 默认的按文件隔离，不同文件的应用才不会串用。
 */
export const test = baseTest
  // 应用写出的全部日志，包括初始化时的。用例中断言日志用 logs。
  .extend("logCapture", { scope: "file" }, () => new LogCapture())
  // 应用的环境变量，默认为空；连接数据库的变量由 database 夹具提供。
  .extend("environment", { scope: "file" }, {} as NodeJS.ProcessEnv)
  // 只供测试的控制器，与 AppModule 一同注册。
  .extend("controllers", { scope: "file" }, [] as Type[])
  // database 夹具复制的库，默认是执行过迁移的模板库，应用启动时没有待执行的迁移；template1 是空库，应用启动时
  // 从头执行迁移。
  .extend("template", { scope: "file" }, TEMPLATE_DATABASE)
  .extend("database", { scope: "file" }, async ({ template }, { onCleanup }) => {
    const { database, drop } = await createTestDatabase(template);
    // 应用关闭之后才删除。
    onCleanup(drop);
    return database;
  })
  .extend(
    "app",
    { scope: "file" },
    async ({ logCapture, database, environment, controllers }, { onCleanup }) => {
      // 与 main.ts 用同一个校验函数，但配置只来自 database 与 environment：经 load 传入，不取自也不写入进程的
      // 环境变量。
      const rootModule = AppModule.forRoot({
        ignoreEnvFile: true,
        skipProcessEnv: true,
        load: [() => validateEnv({ ...database, ...environment })],
      });
      // 与 app.module.ts 用同一个工厂函数，级别同样取自配置，只是日志写进 logs。
      const moduleRef = await Test.createTestingModule({ imports: [rootModule], controllers })
        .overrideProvider(PARAMS_PROVIDER_TOKEN)
        .useFactory({
          factory: (config: ConfigService<EnvironmentVariables, true>, cls: ClsService) =>
            createLoggerParams(config, cls, logCapture),
          inject: [ConfigService, ClsService],
        })
        .compile();
      const app = moduleRef.createNestApplication<NestNodeApplication>(
        new NodeAdapter(nodeAdapterOptions),
      );
      // 夹具抛出错误时 Vitest 不执行这个夹具的 onCleanup，初始化失败要自己关闭应用，释放已创建的资源。
      try {
        setupApplication(app);
        await app.init();
      } catch (error) {
        await app.close();
        throw error;
      }
      onCleanup(() => app.close());
      return app;
    },
  )
  // 本用例开始之后写出的日志。依赖 app：只取 logs 的用例也要先初始化应用，new Logger() 的日志才写进 logCapture。
  .extend("logs", ({ app: _app, logCapture }) => new LogView(logCapture))
  // 用例失败时，把本用例开始之后写出的日志写到标准错误，通过时不输出：断言只说明结果不符，异常与堆栈这类原因记在
  // 日志中。Vitest 的报告把这些输出列在该用例名下。auto 让每个用例都带上它；只依赖 logCapture，不用应用的用例不会
  // 因此初始化应用。
  .extend("failureLogs", { auto: true }, ({ logCapture, onTestFailed }) => {
    const view = new LogView(logCapture);
    onTestFailed(() => {
      for (const line of view.lines) console.error(JSON.stringify(line));
    });
  });
