// 入口在 Nest 的依赖注入之外设置的日志：pino 接管之前的启动日志器、命令的日志器，以及进程因未捕获的错误退出前的
// fatal 日志。应用中 pino 的选项在 logging.config.ts 中。
import { ConsoleLogger, filterLogLevels, Logger, type LogLevel } from "@nestjs/common";

import { envSchema } from "#/core/config/env.validation.ts";

/**
 * 启动日志器与命令的日志器输出的级别：`LOG_LEVEL` 及以上，与应用中 pino 的级别相同。值未经校验，无效时按默认值，由
 * `envSchema` 的校验报错，不经这个校验的命令不报。级别在代码中指定，Nest 的 `NEST_LOG_LEVEL` 环境变量不起作用。
 */
export function consoleLogLevels(value: string | undefined): LogLevel[] {
  const schema = envSchema.shape.LOG_LEVEL;
  // parse(undefined) 得到默认值。
  const level = schema.safeParse(value).data ?? schema.parse(undefined);
  return filterLogLevels(`>=${level}`);
}

/**
 * 启动日志器：pino 接管之前的日志由它输出，字段与级别同之后的日志。`main.ts` 在配置校验之前创建它，所以直接传入
 * 进程环境变量 `LOG_LEVEL` 的值。
 */
export function createStartupLogger(logLevel: string | undefined): ConsoleLogger {
  return new ConsoleLogger({ json: true, logLevels: consoleLogLevels(logLevel) });
}

/** 各级日志都写到标准错误的 `ConsoleLogger`，写法同 `@nestjs/mcp` 的 `McpStdioLogger`。 */
class StderrConsoleLogger extends ConsoleLogger {
  protected override printMessages(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    _writeStreamType?: "stdout" | "stderr",
    errorStack?: unknown,
    params?: Record<string, unknown>,
  ): void {
    super.printMessages(messages, context, logLevel, "stderr", errorStack, params);
  }
}

/**
 * 命令入口 `cli.ts` 的日志器：字段与级别同启动日志器，也直接传入进程环境变量 `LOG_LEVEL` 的值；各级日志都写到
 * 标准错误（`ConsoleLogger` 本身把 `error`、`fatal` 以外的级别写到标准输出），标准输出只留给命令的结果。
 */
export function createCommandLogger(logLevel: string | undefined): ConsoleLogger {
  return new StderrConsoleLogger({ json: true, logLevels: consoleLogLevels(logLevel) });
}

/**
 * 未捕获的异常与未处理的拒绝使进程退出前，用当时的日志器记一条 fatal 日志。只观察：之后 Node.js 照常把错误栈写到
 * 标准错误，以退出码 1 结束进程，不等仍打开的连接与定时器，见 Node.js 文档的
 * [uncaughtExceptionMonitor](https://nodejs.org/api/process.html#event-uncaughtexceptionmonitor)。改成监听
 * `uncaughtException` 或 `unhandledRejection` 时，Node.js 不再按默认方式退出。
 */
export function logUncaughtErrors(): void {
  process.on("uncaughtExceptionMonitor", (error, origin) => {
    new Logger("Process").fatal(error, { origin });
  });
}
