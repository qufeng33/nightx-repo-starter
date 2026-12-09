import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

import { AppModule } from "#/app.module.ts";
import { processEnvConfig } from "#/core/config/env.validation.ts";

/**
 * 创建 Nest 独立应用，调用 `run`，结束后关闭应用，供要用应用的服务的命令使用：`run` 中用 `app.get()` 取服务，同
 * Nest 文档的「Standalone applications」。根模块与环境变量的校验同 `main.ts`，所以要求应用的全部环境变量，创建时
 * 同样执行尚未执行的迁移、检查初始管理员，只是不监听端口。日志器沿用 `cli.ts` 设置的。
 *
 * 创建失败时同应用启动失败：创建模块与 provider 时出错（如环境变量无效、连不上数据库），Nest 记下错误并以退出码 1
 * 结束进程；生命周期钩子出错（如没有管理员又没设 `ADMIN_PASSWORD_HASH`）时拒绝，Nest 不返回应用，这个错误要使进程
 * 退出，不能捕获后继续运行，见 README 的「命令」。`run` 抛出的错误在关闭应用后原样抛出。
 */
export async function withApplicationContext<T>(
  run: (app: INestApplicationContext) => Promise<T>,
): Promise<T> {
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(processEnvConfig));
  try {
    return await run(app);
  } finally {
    await app.close();
  }
}
