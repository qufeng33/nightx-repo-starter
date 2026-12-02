import type { IncomingMessage, ServerResponse } from "node:http";

import { ConsoleLogger, filterLogLevels, type LogLevel } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { ClsService } from "nestjs-cls";
import { nativeLoggerOptions, type Params } from "nestjs-pino";
import type { DestinationStream, Level, SerializedRequest, SerializedResponse } from "pino";
import type { Options } from "pino-http";

import { type EnvironmentVariables, envSchema } from "#/core/config/env.validation.ts";
import type { AppContext } from "#/core/context/app-context.ts";

/** 每条日志顶层都带当前上下文的追踪 id（`traceId`）与 `clientIp`；不在上下文中时没有这两个字段。 */
function contextFields(cls: ClsService<AppContext>): { traceId?: string; clientIp?: string } {
  return { traceId: cls.getId(), clientIp: cls.get("clientIp") };
}

/**
 * 是否记请求日志：只记有上下文的请求，即 `setupApplication()` 为之建立了上下文的 /api 下的请求；
 * 探针没有上下文，不记。
 */
export function shouldLogRequest(cls: ClsService): boolean {
  return cls.isActive();
}

function requestLogLevel(
  _request: IncomingMessage,
  response: ServerResponse,
  error?: Error,
): Level {
  return error || response.statusCode >= 500 ? "error" : "info";
}

/**
 * 请求日志的 `req` 与 `res` 只记这里列出的字段。其余请求头与响应头都不记，包括 Authorization、Cookie、
 * Set-Cookie 与以后新增的凭据头；要多记字段时加在这里。
 */
const requestLogSerializers = {
  // id 是追踪 id。url 带查询字符串，凭据不要放在查询参数里。
  req: (request: SerializedRequest) => ({
    id: request.id,
    method: request.method,
    url: request.url,
    headers: { "user-agent": request.headers["user-agent"] },
  }),
  res: (response: SerializedResponse) => ({ statusCode: response.statusCode }),
};

/**
 * `LOG_LEVEL` 对应的 pino 级别。`LOG_LEVEL` 用 Nest 的级别名，与输出的 `level` 字段相同：`NativeLogger` 把 Nest 的
 * `verbose`、`log` 写成 pino 的 `trace`、`info`，`nativeLoggerOptions` 输出时再写回 `verbose`、`log`。
 */
const PINO_LEVELS = {
  verbose: "trace",
  debug: "debug",
  log: "info",
  warn: "warn",
  error: "error",
} satisfies Record<EnvironmentVariables["LOG_LEVEL"], Level>;

/**
 * 启动日志器输出的级别：`LOG_LEVEL` 及以上，与之后 pino 的级别相同。值未经校验，无效时按默认值，随后的配置
 * 校验报出这个错误。级别在代码中指定，Nest 的 `NEST_LOG_LEVEL` 环境变量不起作用。
 */
export function startupLogLevels(value: string | undefined): LogLevel[] {
  const schema = envSchema.shape.LOG_LEVEL;
  // parse(undefined) 得到默认值。
  const level = schema.safeParse(value).data ?? schema.parse(undefined);
  return filterLogLevels(`>=${level}`);
}

/**
 * 启动日志器：pino 接管之前的日志由它输出，字段与级别同之后的日志。`main.ts` 与 `migrate.ts` 在配置校验之前
 * 创建它，所以直接传入进程环境变量 `LOG_LEVEL` 的值。
 */
export function createStartupLogger(logLevel: string | undefined): ConsoleLogger {
  return new ConsoleLogger({ json: true, logLevels: startupLogLevels(logLevel) });
}

/**
 * nestjs-pino 的参数，`LoggerModule.forRootAsync()` 的 `useFactory`：级别取自配置的 `LOG_LEVEL`，上下文字段取自
 * 注入的 `cls`。不用静态的 `ClsServiceManager.getClsService()`：nestjs-cls 文档要求只在确有必要时使用它，用它代替
 * 依赖注入时难以替换 `ClsService`，代码不好测试。测试另传 `destination`，把日志写到收集器而不是标准输出。
 */
export function createLoggerParams(
  config: ConfigService<EnvironmentVariables, true>,
  cls: ClsService<AppContext>,
  destination?: DestinationStream,
): Params {
  const options: Options = {
    // 字段名与格式同 Nest 的 ConsoleLogger 的 JSON 输出，与 main.ts 的启动日志器一致。
    ...nativeLoggerOptions,
    level: PINO_LEVELS[config.get("LOG_LEVEL", { infer: true })],
    // 请求日志的错误保留 pino-http 默认的 err 字段。改名为 error 时，pino-http 给 error 注册错误序列化器，
    // NativeLogger 已序列化的 error 会再被处理一遍，多出 "type": "Object"。
    // pino-http 之后执行的代码写的日志带它绑定的 req，字段同请求日志。不开 quietReqLogger：开启后这些日志的 req
    // 换成一个与 traceId 相同的 reqId，看不出是哪个接口。
    mixin: () => contextFields(cls),
    autoLogging: { ignore: () => !shouldLogRequest(cls) },
    customLogLevel: requestLogLevel,
    serializers: requestLogSerializers,
  };
  return { pinoHttp: destination ? [options, destination] : options };
}
