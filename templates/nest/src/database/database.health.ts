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
      .attempt(() => this.ping())
      .withTimeout(PING_TIMEOUT_MS);
  }

  // 时限落在查询本身：到时驱动向服务器发取消请求，服务器上的查询随之停止；5 秒后查询仍没有结束（如网络中断）时，
  // 驱动关闭这条连接，卡住的连接不会再被取用。
  // 结果不带查询的返回值：attempt() 的返回值会被加进检查结果，terminus 12.2.0 对此警告已弃用。
  private async ping(): Promise<void> {
    await this.db.$client.query("select 1", [], { timeout: PING_TIMEOUT_MS });
  }
}
