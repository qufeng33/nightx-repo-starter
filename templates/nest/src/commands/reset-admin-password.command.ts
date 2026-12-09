import { Command } from "commander";

import { CredentialsService } from "#/modules/auth/credentials.service.ts";
import { ADMIN_USERNAME } from "#/modules/auth/initial-admin.service.ts";

import { withApplicationContext } from "./application-context.ts";

/**
 * `reset-admin-password`：重置管理员的密码，用于忘记密码时。新密码随机生成，写到标准输出；以它登录后须先修改密码，
 * 此前签发的令牌都失效。要求应用的全部环境变量，见 {@link withApplicationContext}。用法见 README 的「登录与令牌」。
 */
export function resetAdminPasswordCommand(): Command {
  return new Command("reset-admin-password")
    .description(`重置管理员 ${ADMIN_USERNAME} 的密码，输出随机生成的新密码，登录后须先修改`)
    .action(async () => {
      const password = await withApplicationContext((app) =>
        app.get(CredentialsService).resetPassword(ADMIN_USERNAME),
      );
      process.stdout.write(`${password}\n`);
    });
}
