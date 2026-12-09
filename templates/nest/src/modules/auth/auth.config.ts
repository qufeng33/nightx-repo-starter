import type { AuthenticationModuleOptions, PasswordHasherOptions } from "@nestjs/authentication";
import type { ConfigService } from "@nestjs/config";

import type { EnvironmentVariables } from "#/core/config/env.validation.ts";

/**
 * 计算密码哈希的参数，应用与 `pnpm hash-password` 共用：`ADMIN_PASSWORD_HASH` 要按应用的参数计算。空对象即认证库
 * 的默认值。
 */
export const passwordHasherOptions: PasswordHasherOptions = {};

/**
 * `AuthenticationModule.forRootAsync()` 的 `useFactory`：访问令牌的签名密钥取自 `JWT_SECRET`，令牌的期限等其余选项用
 * 认证库的默认值，见 README 的「登录与令牌」。
 */
export function createAuthenticationOptions(
  config: ConfigService<EnvironmentVariables, true>,
): AuthenticationModuleOptions {
  return {
    password: passwordHasherOptions,
    accessToken: { key: config.get("JWT_SECRET", { infer: true }) },
  };
}
