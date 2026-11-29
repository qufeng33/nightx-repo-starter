import type { NestNodeApplication } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { PARAMS_PROVIDER_TOKEN } from "nestjs-pino";
import { test } from "vite-plus/test";
import { AppModule } from "../../src/app.module.ts";
import { applicationOptions, createNodeAdapter, setupApplication } from "../../src/app.setup.ts";
import { createAppConfig } from "../../src/core/config/app-config.ts";
import { createLoggerParams } from "../../src/core/logging/logger-params.ts";
import { LogCapture } from "./log-capture.ts";

/**
 * 返回带 `app` 与 `logs` 两个夹具的 `test`。应用按 `environment` 解析配置，与 `main.ts` 走同一套设置，
 * 只是不监听端口（用 `app.inject()` 发请求），日志写进 `logs`。
 *
 * 每个测试文件只建一个应用，文件里的用例共用，全部结束后关闭：nestjs-pino 在模块级只保留一个
 * pino-http 实例，靠 Vitest 默认的按文件隔离才不会在文件之间串用。
 */
export function createAppTest(environment: NodeJS.ProcessEnv = {}) {
  return test
    .extend("logs", { scope: "file" }, () => new LogCapture())
    .extend("app", { scope: "file" }, async ({ logs }, { onCleanup }) => {
      const config = createAppConfig(environment);
      const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
        .overrideProvider(PARAMS_PROVIDER_TOKEN)
        .useValue(createLoggerParams(logs))
        .compile();
      const app = moduleRef.createNestApplication<NestNodeApplication>(
        createNodeAdapter(config),
        applicationOptions,
      );
      setupApplication(app);
      await app.init();
      onCleanup(() => app.close());
      return app;
    });
}
