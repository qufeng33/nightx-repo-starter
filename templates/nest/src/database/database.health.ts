import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { HealthIndicatorService } from "@nestjs/terminus";

import type { Database } from "./database.ts";

const PING_TIMEOUT_MS = 1000;

/** `/readyz` 的数据库检查：`select 1` 在 1 秒内返回为正常。 */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @InjectDrizzle() private readonly db: Database,
  ) {}

  isHealthy(key: string) {
    return this.healthIndicatorService
      .check(key)
      .attempt(({ signal }) => this.ping(signal))
      .withTimeout(PING_TIMEOUT_MS);
  }

  // 时限到时 terminus 中止 signal，驱动取消查询：正在执行的，向服务器发取消请求，服务器上的查询随之停止，5 秒后仍没有
  // 结束（如网络中断）时关闭这条连接，卡住的连接不会再被取用；还在排队等空闲连接的，取得连接后不发出。
  // 结果不带查询的返回值：attempt() 的返回值会被加进检查结果，terminus 12.2.0 对此警告已弃用。
  private async ping(signal: AbortSignal): Promise<void> {
    await this.db.$client.query("select 1", [], { signal });
  }
}
