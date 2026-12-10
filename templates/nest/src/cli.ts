// 命令入口，构建为 dist/cli.mjs：命令写在 src/commands/ 中，在这里注册。用法见 README 的「命令」。
import "./core/validation/zod-locale.ts";
import { Logger } from "@nestjs/common";
import { Command } from "commander";

import { hashPasswordCommand } from "./commands/hash-password.command.ts";
import { migrateCommand } from "./commands/migrate.command.ts";
import { resetAdminPasswordCommand } from "./commands/reset-admin-password.command.ts";
import { createCommandLogger, logUncaughtErrors } from "./core/logging/logger.ts";

Logger.overrideLogger(createCommandLogger(process.env.LOG_LEVEL));
logUncaughtErrors();

const program = new Command()
  .addCommand(migrateCommand())
  .addCommand(hashPasswordCommand())
  .addCommand(resetAdminPasswordCommand());

// 命令抛出的错误使 parseAsync() 拒绝，由 logUncaughtErrors() 记日志后以退出码 1 结束。不在这里捕获后设退出码，理由
// 见 README 的「命令」。未知的命令与选项由 commander 报错并结束进程。
await program.parseAsync();
