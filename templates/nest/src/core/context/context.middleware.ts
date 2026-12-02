import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { ClsMiddleware, type ClsService } from "nestjs-cls";

import { type AppContext, generateTraceId } from "./app-context.ts";

/**
 * 返回追踪 id 的响应头。不叫 `X-Request-Id`：追踪 id 标识一个入口的一次执行，请求之外的入口（如定时任务）也有，
 * 见 `AppContext`。
 */
const TRACE_ID_HEADER = "X-Trace-Id";

/**
 * 为每个 HTTP 请求建立上下文的中间件，由 `setupApplication()` 用 `app.use()` 挂载。
 * nestjs-cls 先生成追踪 id，再调用 `setup`；追踪 id 同时写进响应头与 `req.id`，pino-http 复用 `req.id`，
 * 不另外生成。不采用客户端传来的同名请求头，id 只由服务端生成。
 */
export function createContextMiddleware(): ClsMiddleware["use"] {
  return new ClsMiddleware({
    generateId: true,
    idGenerator: generateTraceId,
    setup: (cls: ClsService, request: NodeRequest, response: NodeResponse) => {
      const context = cls as ClsService<AppContext>;
      const traceId = context.getId();
      request.id = traceId;
      response.setHeader(TRACE_ID_HEADER, traceId);
      context.set("clientIp", request.ip);
      context.set("userAgent", request.headers["user-agent"]);
    },
  }).use;
}
