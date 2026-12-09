// 迁移入口，构建为 dist/migrate.mjs，供发布流程在启动应用之前单独执行迁移。应用启动时同样会执行，两者都持有
// 咨询锁，同时运行时依次执行。用法见 README 的「数据库」。
import "./core/validation/zod-locale.ts";
import { Logger } from "@nestjs/common";

import { validateDatabaseEnv } from "./core/config/env.validation.ts";
import { createStartupLogger } from "./core/logging/logging.config.ts";
import { connectionConfig } from "./database/database.config.ts";
import { runMigrations } from "./database/migrations.ts";

Logger.overrideLogger(createStartupLogger(process.env.LOG_LEVEL));

try {
  await runMigrations(connectionConfig(validateDatabaseEnv(process.env)));
} catch (error) {
  new Logger("Migrations").error(error);
  process.exitCode = 1;
}
