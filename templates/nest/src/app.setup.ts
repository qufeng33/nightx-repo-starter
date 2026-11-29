// main.ts 与测试共用的应用设置。写在应用实例上、模块里注册不了的设置都放在这里，测试才能与生产走同一套接线。
import type { INestApplication, NestApplicationOptions } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import { Logger } from "nestjs-pino";
import type { AppConfig } from "./core/config/app-config.ts";
import { createContextMiddleware } from "./core/context/context.middleware.ts";

export const applicationOptions = {
  // 启动日志先缓存，替换成 pino 后再输出，不经 Nest 自带的日志格式。
  bufferLogs: true,
  // 关闭过程中进来的新请求得到 503，已在处理的请求照常完成。
  return503OnClosing: true,
} satisfies NestApplicationOptions;

export function createNodeAdapter(config: AppConfig): NodeAdapter {
  return new NodeAdapter({ trustProxy: config.trustProxy });
}

/** 在 `init()`（`listen()` 会调用它）之前调用。 */
export function setupApplication(app: INestApplication): void {
  // 在 init() 之前 use() 的中间件先于请求体解析器和模块注册的中间件（包括 pino-http）执行，
  // 请求体解析失败的请求也有上下文与追踪 id。
  app.use(createContextMiddleware());
  app.useLogger(app.get(Logger));
}
