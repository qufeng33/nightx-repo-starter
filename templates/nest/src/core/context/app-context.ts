import { randomBytes } from "node:crypto";
import type { ClsStore } from "nestjs-cls";

/**
 * 每个入口（HTTP 请求、以后的定时任务）的上下文，经 `ClsService<AppContext>` 读写，日志与审计从这里取值。
 * HTTP 请求的上下文由 `createContextMiddleware()` 建立。请求之外没有上下文，`get()` 返回 `undefined`，
 * `set()` 抛出错误；要先用 `ClsService.run()` 建立上下文，再设置 `traceId`。
 */
export interface AppContext extends ClsStore {
  /** 追踪 id，由 `generateTraceId()` 生成。 */
  traceId: string;
  /** 客户端地址：`X-Forwarded-For` 中最左边的地址，没有该请求头时为连接的对端地址，见 `nodeAdapterOptions`。 */
  clientIp?: string;
  userAgent?: string;
}

/** 生成追踪 id：16 个随机字节的 32 位小写十六进制，与 W3C Trace Context 的 trace-id 格式相同。 */
export function generateTraceId(): string {
  return randomBytes(16).toString("hex");
}
