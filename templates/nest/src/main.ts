import "./core/validation/zod-locale.ts";
import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";

import { AppModule } from "./app.module.ts";
import { nodeAdapterOptions, setupApplication } from "./app.setup.ts";
import { type EnvironmentVariables, validateEnv } from "./core/config/env.validation.ts";
import { createStartupLogger } from "./core/logging/logging.config.ts";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestNodeApplication>(
    // .env 由启动脚本的 --env-file-if-exists 读入进程的环境变量，ConfigModule 不读 .env 文件。
    AppModule.forRoot({ ignoreEnvFile: true, validate: validateEnv }),
    new NodeAdapter(nodeAdapterOptions),
    // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- 选项类型是类，文档写法是传对象字面量
    {
      // 启动日志器：setupApplication() 换成 pino 之前的日志由它输出，应用创建失败时的错误也是。字段与级别都与
      // 之后的日志相同。不缓存启动日志：缓存时，启动卡住期间一行都不输出。
      logger: createStartupLogger(process.env.LOG_LEVEL),
      // 不开 return503OnClosing：开启后，关闭流程一开始，路由的第一层就对之后的全部请求返回纯文本的 503，不经过上下文
      // 与日志中间件，HealthModule 等待期间本应照常处理的请求也被拒绝。
    },
  );
  setupApplication(app);
  // 收到这两个信号时执行 Nest 的关闭流程；收到 SIGTERM 时，HealthModule 在关闭 HTTP 服务之前等待，onModuleDestroy()
  // 在等待之前执行，顺序见 README 的「健康检查与停机」。不传信号时 Nest 还监听
  // SIGSEGV 等崩溃信号，真实崩溃时调用 JS 监听器不安全，进程可能停止响应而不退出，见 Node.js 文档的
  // [Signal events](https://nodejs.org/api/process.html#signal-events)。其他信号按 Node.js 的默认行为结束进程。
  app.enableShutdownHooks(["SIGTERM", "SIGINT"]);
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  await app.listen(config.get("PORT", { infer: true }));
  new Logger("Bootstrap").log(`已启动：${await app.getUrl()}`);
}

// 未捕获的异常与未处理的拒绝使进程退出前，记一条 fatal 日志。只观察：之后 Node.js 照常把错误栈写到标准错误，
// 以退出码 1 结束进程，见 Node.js 文档的 [uncaughtExceptionMonitor](https://nodejs.org/api/process.html#event-uncaughtexceptionmonitor)。
// 改成监听 uncaughtException 或 unhandledRejection 时，Node.js 不再按默认方式退出。
process.on("uncaughtExceptionMonitor", (error, origin) => {
  new Logger("Process").fatal(error, { origin });
});

await bootstrap();
