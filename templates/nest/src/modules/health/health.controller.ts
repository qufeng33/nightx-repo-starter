import { Controller, Get } from "@nestjs/common";
import { HealthCheck, type HealthCheckResult, HealthCheckService } from "@nestjs/terminus";

/**
 * Kubernetes 探针的端点，探针只看状态码：200 表示通过，503 表示失败。
 * `/livez` 只反映进程本身，不检查数据库等外部依赖，否则依赖故障时 Kubernetes 会反复重启所有 Pod；
 * `/readyz` 失败时 Pod 暂时不接收流量，依赖的检查放在这里。
 */
@Controller()
export class HealthController {
  constructor(private readonly health: HealthCheckService) {}

  @Get("livez")
  @HealthCheck()
  livez(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }

  @Get("readyz")
  @HealthCheck()
  readyz(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }
}
