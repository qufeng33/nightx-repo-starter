import { type DynamicModule, Module, StandardSchemaValidationPipe } from "@nestjs/common";
import { ConfigModule, type ConfigModuleOptions, ConfigService } from "@nestjs/config";
import { APP_FILTER, APP_PIPE } from "@nestjs/core";
import { DrizzleModule } from "@nestjs/drizzle";
import { ClsModule, ClsService } from "nestjs-cls";
import { LoggerModule } from "nestjs-pino";

import { AllExceptionsFilter } from "./core/http/all-exceptions.filter.ts";
import { createLoggerParams } from "./core/logging/logging.config.ts";
import { createDrizzleOptions } from "./database/database.config.ts";
import { HealthModule } from "./modules/health/health.module.ts";

@Module({
  imports: [
    // 中间件由 setupApplication() 挂载，这里只注册 ClsService。
    // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- 选项类型是类，文档写法是传对象字面量
    ClsModule.forRoot({ global: true }),
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService, ClsService],
      useFactory: createLoggerParams,
    }),
    // 工厂先执行尚未执行的迁移，应用创建完成之前数据库已是最新。
    DrizzleModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: createDrizzleOptions,
    }),
    HealthModule,
  ],
  // 全局的守卫、管道、拦截器与过滤器都注册在这里，同一类按在数组中的先后启用，见 README 的「应用的组装」。
  providers: [
    // 校验参数装饰器的 schema 选项，见 README 的「请求校验」。
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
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
