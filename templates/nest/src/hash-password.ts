// 计算初始管理员的密码哈希（环境变量 ADMIN_PASSWORD_HASH 的值）的入口，构建为 dist/hash-password.mjs。在终端中输入
// 两次密码，输入时不回显；提示写到标准错误，标准输出只有哈希。用法见 README 的「登录与令牌」。
import "./core/validation/zod-locale.ts";
import { cancel, isCancel, password } from "@clack/prompts";
import { PasswordHasher } from "@nestjs/authentication";

import { passwordHasherOptions } from "./modules/auth/auth.config.ts";
import { newPasswordSchema } from "./modules/auth/auth.schemas.ts";

const output = process.stderr;

/** 输入不满足的设置密码的规则，用「；」连接；都满足时为 `undefined`。 */
function violatedRules(value: string | undefined): string | undefined {
  const result = newPasswordSchema.safeParse(value ?? "");
  return result.success ? undefined : result.error.issues.map((issue) => issue.message).join("；");
}

async function main(): Promise<boolean> {
  // 不检查时，标准输入不是终端（如管道、/dev/null）的提示不能完成，进程等到标准输入结束就以 13 退出，只留一条未完成的
  // 顶层 await 的警告。
  if (!process.stdin.isTTY) {
    cancel("要在终端中运行：在容器中运行时，docker run 与 kubectl exec 加 -it", { output });
    return false;
  }
  const first = await password({ message: "管理员的密码", validate: violatedRules, output });
  if (isCancel(first)) {
    cancel("已取消", { output });
    return false;
  }
  const second = await password({ message: "再输入一次", output });
  if (isCancel(second)) {
    cancel("已取消", { output });
    return false;
  }
  if (second !== first) {
    cancel("两次输入的密码不同", { output });
    return false;
  }
  process.stdout.write(`${await new PasswordHasher(passwordHasherOptions).hash(first)}\n`);
  return true;
}

if (!(await main())) {
  process.exitCode = 1;
}
