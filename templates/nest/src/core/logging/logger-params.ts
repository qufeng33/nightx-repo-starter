import type { IncomingMessage, ServerResponse } from "node:http";
import { ClsServiceManager } from "nestjs-cls";
import type { Params } from "nestjs-pino";
import type { DestinationStream, Level } from "pino";
import type { Options } from "pino-http";
import type { AppContext } from "../context/app-context.ts";

/** Kubernetes 探针的路径，探针每隔几秒请求一次，成功时不记录请求日志。 */
const PROBE_PATHS = new Set(["/livez", "/readyz"]);

/** 每条日志顶层都带当前上下文的 `traceId` 与 `clientIp`；不在上下文中时没有这两个字段。 */
function contextFields(): Partial<Pick<AppContext, "traceId" | "clientIp">> {
  const cls = ClsServiceManager.getClsService<AppContext>();
  return { traceId: cls.get("traceId"), clientIp: cls.get("clientIp") };
}

function requestLogLevel(
  request: IncomingMessage,
  response: ServerResponse,
  error?: Error,
): Level | "silent" {
  if (error || response.statusCode >= 500) return "error";
  const path = request.url?.split("?", 1)[0];
  if (path !== undefined && PROBE_PATHS.has(path) && response.statusCode < 400) return "silent";
  return "info";
}

/** nestjs-pino 的参数。测试传入 `destination`，把日志写到收集器而不是标准输出。 */
export function createLoggerParams(destination?: DestinationStream): Params {
  const options: Options = {
    // 不开 quietReqLogger：开启后请求内的日志另带一个与 traceId 相同的 reqId 字段。
    mixin: contextFields,
    customLogLevel: requestLogLevel,
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
      censor: "[已隐藏]",
    },
  };
  return { pinoHttp: destination ? [options, destination] : options };
}
