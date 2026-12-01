import type { ClsStore } from "nestjs-cls";
import { v7 } from "uuid";

/**
 * 每个入口（HTTP 请求、以后的定时任务）的上下文，经 `ClsService<AppContext>` 读写，日志与审计从这里取值。
 * 追踪 id 不在这里：它由 nestjs-cls 生成并保存在 `CLS_ID` 下，用 `ClsService.getId()` 读取。
 * HTTP 请求的上下文由 `createContextMiddleware()` 建立。请求之外没有上下文，`get()` 与 `getId()` 返回
 * `undefined`，`set()` 抛出错误；要先用 `@UseCls()` 建立上下文，见 README 的「请求上下文与追踪 id」。
 */
export interface AppContext extends ClsStore {
  /** 客户端地址：`X-Forwarded-For` 中最左边的地址，没有该请求头时为连接的对端地址，见 `nodeAdapterOptions`。 */
  clientIp?: string;
  userAgent?: string;
}

/**
 * 生成追踪 id，交给 nestjs-cls 的 `idGenerator`：36 位带连字符的 UUID v7。同一进程中按生成顺序递增，同一毫秒内
 * 也是。不要把 `v7` 直接交给 `idGenerator`：nestjs-cls 调用时传入请求或方法参数，`v7` 收到参数就不再使用保证
 * 递增的计数器。
 */
export function generateTraceId(): string {
  return v7();
}
