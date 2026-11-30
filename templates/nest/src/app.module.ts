import { type DynamicModule, Module } from "@nestjs/common";
import { ConfigModule, type ConfigModuleOptions, ConfigService } from "@nestjs/config";
import { ClsModule } from "nestjs-cls";
import { LoggerModule } from "nestjs-pino";
import { createLoggerParams } from "./core/logging/logging.config.ts";
import { HealthModule } from "./modules/health/health.module.ts";

@Module({
  imports: [
    // 中间件由 setupApplication() 挂载，这里只注册 ClsService。
    ClsModule.forRoot({ global: true }),
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: createLoggerParams,
    }),
    HealthModule,
  ],
})
export class AppModule {
  /**
   * 带上配置的根模块。`options` 交给 `ConfigModule.forRoot()`：`main.ts` 传入读取并校验进程环境变量的选项，
   * 测试传入各测试文件的配置，不读写 `process.env`。
   */
  static forRoot(options: ConfigModuleOptions): DynamicModule {
    return { module: AppModule, imports: [ConfigModule.forRoot(options)] };
  }
}
