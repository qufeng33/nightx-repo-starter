import { cancel, isCancel, password } from "@clack/prompts";
import { PasswordHasher } from "@nestjs/authentication";
import { Command } from "commander";

import { passwordHasherOptions } from "#/modules/auth/auth.config.ts";
import { newPasswordSchema } from "#/modules/auth/auth.schemas.ts";

const output = process.stderr;

/** 输入不满足的设置密码的规则，用「；」连接；都满足时为 `undefined`。 */
function violatedRules(value: string | undefined): string | undefined {
  const result = newPasswordSchema.safeParse(value ?? "");
  return result.success ? undefined : result.error.issues.map((issue) => issue.message).join("；");
}

/** 没有得到哈希：把原因写到标准错误，退出码设为 1。取消等是预期的情况，不抛出错误，不记 fatal 日志。 */
function fail(message: string): void {
  cancel(message, { output });
  process.exitCode = 1;
}

/** 输入两次密码，把哈希写到标准输出。 */
async function hashPassword(): Promise<void> {
  // 不检查时，标准输入不是终端（如管道、/dev/null）的提示不能完成，进程等到标准输入结束就以 13 退出，只留一条未完成的
  // 顶层 await 的警告。
  if (!process.stdin.isTTY) {
    fail("要在终端中运行：在容器中运行时，docker run 与 kubectl exec 加 -it");
    return;
  }
  const first = await password({ message: "管理员的密码", validate: violatedRules, output });
  if (isCancel(first)) {
    fail("已取消");
    return;
  }
  const second = await password({ message: "再输入一次", output });
  if (isCancel(second)) {
    fail("已取消");
    return;
  }
  if (second !== first) {
    fail("两次输入的密码不同");
    return;
  }
  process.stdout.write(`${await new PasswordHasher(passwordHasherOptions).hash(first)}\n`);
}

/**
 * `hash-password`：计算初始管理员的密码哈希，即环境变量 `ADMIN_PASSWORD_HASH` 的值。在终端中输入两次密码，输入时不
 * 回显；提示写到标准错误，标准输出只有哈希。不需要应用的环境变量，不连数据库。用法见 README 的「登录与令牌」。
 */
export function hashPasswordCommand(): Command {
  return new Command("hash-password")
    .description("在终端中输入初始管理员的密码，输出 ADMIN_PASSWORD_HASH 的值")
    .action(hashPassword);
}
