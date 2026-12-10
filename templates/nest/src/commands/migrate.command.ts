import { Command } from "commander";

import { validateDatabaseEnv } from "#/core/config/env.validation.ts";
import { connectionConfig } from "#/database/database.config.ts";
import { runMigrations } from "#/database/migrations.ts";

/**
 * `migrate`：只执行迁移，供发布流程在启动新版本之前单独运行。不创建 Nest 应用，只校验连接数据库的环境变量。应用启动时
 * 同样执行迁移，两者都持有咨询锁，同时运行时依次执行。用法见 README 的「数据库」。
 */
export function migrateCommand(): Command {
  return new Command("migrate")
    .description("执行尚未执行的迁移，不启动应用；只校验连接数据库的环境变量")
    .action(async () => {
      await runMigrations(connectionConfig(validateDatabaseEnv(process.env)));
    });
}
