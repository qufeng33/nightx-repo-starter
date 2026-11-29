import { NestFactory } from "@nestjs/core";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module.ts";
import { applicationOptions, createNodeAdapter, setupApplication } from "./app.setup.ts";
import { createAppConfig } from "./core/config/app-config.ts";

const config = createAppConfig(process.env);
const app = await NestFactory.create<NestNodeApplication>(
  AppModule.forRoot(config),
  createNodeAdapter(config),
  applicationOptions,
);
setupApplication(app);
// 收到 SIGTERM 等信号时执行 onModuleDestroy() 等关闭钩子。
app.enableShutdownHooks();
await app.listen(config.port);
app.get(Logger).log(`已启动：${await app.getUrl()}`);
