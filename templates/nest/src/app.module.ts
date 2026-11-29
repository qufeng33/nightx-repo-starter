import { type DynamicModule, Module } from "@nestjs/common";
import { ClsModule } from "nestjs-cls";
import { LoggerModule } from "nestjs-pino";
import type { AppConfig } from "./core/config/app-config.ts";
import { AppConfigModule } from "./core/config/config.module.ts";
import { createLoggerParams } from "./core/logging/logger-params.ts";
import { HealthModule } from "./modules/health/health.module.ts";

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        AppConfigModule.forRoot(config),
        // 中间件由 setupApplication() 挂载，这里只注册 ClsService。
        ClsModule.forRoot({ global: true }),
        LoggerModule.forRoot(createLoggerParams()),
        HealthModule,
      ],
    };
  }
}
