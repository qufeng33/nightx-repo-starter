import { Public } from "@nestjs/authentication";
import { Controller, Get } from "@nestjs/common";
import { HealthCheck, type HealthCheckResult, HealthCheckService } from "@nestjs/terminus";

import { DatabaseHealthIndicator } from "#/database/database.health.ts";

/** 存活探针的路径，不带全局前缀。 */
export const LIVENESS_PATH = "livez";
/** 就绪探针的路径，不带全局前缀。 */
export const READINESS_PATH = "readyz";

/**
 * Kubernetes 探针的端点，探针只看状态码：200 表示通过，503 表示失败或正在停机。
 * `/livez` 只反映进程本身，不检查数据库等外部依赖，否则依赖故障时 Kubernetes 会反复重启所有 Pod；
 * `/readyz` 失败时 Pod 暂时不接收流量，依赖的检查放在这里。
 * 探针不带访问令牌，两个端点都不要求登录。
 */
@Public()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  @Get(LIVENESS_PATH)
  @HealthCheck()
  livez(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }

  @Get(READINESS_PATH)
  @HealthCheck()
  readyz(): Promise<HealthCheckResult> {
    return this.health.check([() => this.database.isHealthy("database")]);
  }
}
