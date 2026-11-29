import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { ClsMiddleware, type ClsService } from "nestjs-cls";
import { type AppContext, generateTraceId } from "./app-context.ts";

/** 返回追踪 id 的响应头。 */
const TRACE_ID_HEADER = "X-Trace-Id";

/**
 * 为每个 HTTP 请求建立上下文的中间件，由 `setupApplication()` 用 `app.use()` 挂载。
 * 生成的追踪 id 同时写进响应头与 `req.id`，pino-http 复用 `req.id`，不另外生成。
 * 不采用客户端传来的同名请求头，id 只由服务端生成。
 */
export function createContextMiddleware(): ClsMiddleware["use"] {
  return new ClsMiddleware({
    setup: (cls: ClsService, request: NodeRequest, response: NodeResponse) => {
      const context = cls as ClsService<AppContext>;
      const traceId = generateTraceId();
      request.id = traceId;
      response.setHeader(TRACE_ID_HEADER, traceId);
      context.set("traceId", traceId);
      context.set("clientIp", request.ip);
      context.set("userAgent", request.headers["user-agent"]);
    },
  }).use;
}
