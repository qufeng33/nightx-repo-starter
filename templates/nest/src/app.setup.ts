// main.ts 与测试共用的应用设置。写在应用实例上、模块里注册不了的设置都放在这里，测试才能与生产走同一套接线。
import type { INestApplication } from "@nestjs/common";
import type { NodeAdapterOptions } from "@nestjs/platform-node";
import { NativeLogger } from "nestjs-pino";

import { createContextMiddleware } from "./core/context/context.middleware.ts";
import { LIVENESS_PATH, READINESS_PATH } from "./modules/health/health.controller.ts";

/** 业务路由的公共前缀。探针不带前缀。 */
const API_PREFIX = "api";

/**
 * NodeAdapter 的选项。信任所有来源的转发头：客户端地址取 `X-Forwarded-For` 中最左边的地址，协议与主机名取
 * `X-Forwarded-Proto`、`X-Forwarded-Host`；这些值是否真实由部署链路保证，要求见 README 的「HTTP 适配器」。
 */
export const nodeAdapterOptions = {
  trustProxy: true,
} satisfies NodeAdapterOptions;

/** 在 `init()`（`listen()` 会调用它）之前调用。 */
export function setupApplication(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX, { exclude: [LIVENESS_PATH, READINESS_PATH] });
  // 只有 /api 下的请求有上下文；探针与其他路径没有追踪 id，也不记请求日志（见 logging.config.ts）。
  // 在 init() 之前 use() 的中间件先于请求体解析器和模块注册的中间件（包括 pino-http）执行，
  // 请求体解析失败的请求也有上下文与追踪 id。
  app.use(`/${API_PREFIX}`, createContextMiddleware());
  // 此后 Nest 的日志与各处 new Logger() 的输出都经 pino 写出，字段同 Nest 的 ConsoleLogger 的 JSON 输出。
  app.useLogger(app.get(NativeLogger));
}
