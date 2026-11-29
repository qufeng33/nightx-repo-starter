import type { IncomingMessage, ServerResponse } from "node:http";
import type { LogLevel } from "@nestjs/common";
import { ClsServiceManager } from "nestjs-cls";
import { nativeLoggerOptions, type Params } from "nestjs-pino";
import type { DestinationStream, Level } from "pino";
import type { Options } from "pino-http";
import type { AppContext } from "../context/app-context.ts";

/** 每条日志顶层都带当前上下文的 `traceId` 与 `clientIp`；不在上下文中时没有这两个字段。 */
function contextFields(): Partial<Pick<AppContext, "traceId" | "clientIp">> {
  const cls = ClsServiceManager.getClsService<AppContext>();
  return { traceId: cls.get("traceId"), clientIp: cls.get("clientIp") };
}

/**
 * pino-http 只处理 /api 下的请求与两个探针。其中只记有上下文的请求，即 `setupApplication()` 为之建立了上下文的
 * /api 下的请求，探针不记。pino-http 在请求进入时调用它，此时上下文中间件已经执行过。
 */
function hasNoContext(): boolean {
  return !ClsServiceManager.getClsService().isActive();
}

function requestLogLevel(
  _request: IncomingMessage,
  response: ServerResponse,
  error?: Error,
): Level {
  return error || response.statusCode >= 500 ? "error" : "info";
}

/**
 * main.ts 的启动日志器输出的级别：`log` 及以上，与 pino 的 `level: "info"` 相同。改级别时两处一起改。
 * 在代码中指定后，Nest 的 `NEST_LOG_LEVEL` 环境变量不起作用。
 */
export const LOG_LEVELS: LogLevel[] = ["log", "warn", "error", "fatal"];

/** nestjs-pino 的参数。测试传入 `destination`，把日志写到收集器而不是标准输出。 */
export function createLoggerParams(destination?: DestinationStream): Params {
  const options: Options = {
    // 字段名与格式同 Nest 的 ConsoleLogger 的 JSON 输出，与 main.ts 的启动日志器一致。
    ...nativeLoggerOptions,
    // 与 LOG_LEVELS 相同。NativeLogger 的 debug、verbose 对应 pino 的 debug、trace，不输出。
    level: "info",
    // 请求日志的错误保留 pino-http 默认的 err 字段。改名为 error 时，pino-http 给 error 注册错误序列化器，
    // NativeLogger 已序列化的 error 会再被处理一遍，多出 "type": "Object"。
    // 不开 quietReqLogger：开启后请求内的日志另带一个与 traceId 相同的 reqId 字段。
    mixin: contextFields,
    autoLogging: { ignore: hasNoContext },
    customLogLevel: requestLogLevel,
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
      censor: "[已隐藏]",
    },
  };
  return { pinoHttp: destination ? [options, destination] : options };
}
