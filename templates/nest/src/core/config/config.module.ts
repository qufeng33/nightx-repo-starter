import { type DynamicModule, Module } from "@nestjs/common";
import { AppConfig } from "./app-config.ts";

/** 全局提供 `main.ts` 解析好的 `AppConfig`。 */
@Module({})
export class AppConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppConfigModule,
      global: true,
      providers: [{ provide: AppConfig, useValue: config }],
      exports: [AppConfig],
    };
  }
}
