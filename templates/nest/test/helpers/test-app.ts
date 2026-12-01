import type { Type } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { ClsService } from "nestjs-cls";
import { PARAMS_PROVIDER_TOKEN } from "nestjs-pino";
import { test } from "vite-plus/test";
import { AppModule } from "../../src/app.module.ts";
import { nodeAdapterOptions, setupApplication } from "../../src/app.setup.ts";
import { type EnvironmentVariables, validateEnv } from "../../src/core/config/env.validation.ts";
import { createLoggerParams } from "../../src/core/logging/logging.config.ts";
import { LogCapture } from "./log-capture.ts";
import { createTestDatabase } from "./test-database.ts";

interface AppTestOptions {
  /** 应用的环境变量，默认为空；连接数据库的变量由 `database` 夹具提供。 */
  environment?: NodeJS.ProcessEnv;
  /** 只供测试的控制器，与 `AppModule` 一同注册。 */
  controllers?: Type[];
  /**
   * `database` 夹具复制的库，默认是执行过迁移的模板库，应用启动时没有待执行的迁移；`template1` 是空库，应用启动时
   * 从头执行迁移。
   */
  template?: string;
}

/**
 * 返回带 `app`、`logs` 与 `database` 三个夹具的 `test`。应用的配置只来自 `database` 与 `environment`，与
 * `main.ts` 走同一套设置，只是不监听端口（用 `app.inject()` 发请求），日志写进 `logs`。
 *
 * 每个测试文件只调用一次，文件里的用例共用一个应用与一个数据库，全部结束后关闭：nestjs-pino 在模块级只保留
 * 一个 pino-http 实例，同一进程里的第二个应用仍把请求日志写进第一个应用的 `logs`；靠 Vitest 默认的按文件隔离，
 * 不同文件的应用才不会串用。
 */
export function createAppTest({
  environment = {},
  controllers = [],
  template,
}: AppTestOptions = {}) {
  return test
    .extend("logs", { scope: "file" }, () => new LogCapture())
    .extend("database", { scope: "file" }, async ({}, { onCleanup }) => {
      const { database, drop } = await createTestDatabase(template);
      // 应用关闭之后才删除。
      onCleanup(drop);
      return database;
    })
    .extend("app", { scope: "file" }, async ({ logs, database }, { onCleanup }) => {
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
            createLoggerParams(config, cls, logs),
          inject: [ConfigService, ClsService],
        })
        .compile();
      const app = moduleRef.createNestApplication<NestNodeApplication>(
        new NodeAdapter(nodeAdapterOptions),
      );
      // 夹具抛出错误时 Vitest 不执行 onCleanup 注册的清理，初始化失败要自己关闭应用，释放已创建的资源。
      try {
        setupApplication(app);
        await app.init();
      } catch (error) {
        await app.close();
        throw error;
      }
      onCleanup(() => app.close());
      return app;
    });
}
