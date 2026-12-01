import { Module } from "@nestjs/common";
import { TerminusModule } from "@nestjs/terminus";
import { DatabaseHealthIndicator } from "../../database/database.health.ts";
import { HealthController } from "./health.controller.ts";

/**
 * 收到 SIGTERM 后、关闭 HTTP 服务之前等待的毫秒数：等待期间照常处理请求，探针返回 503，
 * 让 Kubernetes 先停止把流量转发到本 Pod。行为与部署要求见 README 的「健康检查与停机」。
 */
const SHUTDOWN_DELAY_MS = 5000;

@Module({
  imports: [TerminusModule.forRoot({ gracefulShutdownTimeoutMs: SHUTDOWN_DELAY_MS })],
  controllers: [HealthController],
  providers: [DatabaseHealthIndicator],
})
export class HealthModule {}
