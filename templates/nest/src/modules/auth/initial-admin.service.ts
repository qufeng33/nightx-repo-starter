import { PasswordHasher } from "@nestjs/authentication";
import { Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { EnvironmentVariables } from "#/core/config/env.validation.ts";
import { UsersService } from "#/modules/users/users.service.ts";

/** 初始管理员的用户名。 */
export const ADMIN_USERNAME = "admin";

/**
 * 应用启动时，没有用户名为 {@link ADMIN_USERNAME} 的用户就创建，见 README 的「登录与令牌」。模块初始化时已检查迁移
 * 都已执行，这里的表已是最新。
 */
@Injectable()
export class InitialAdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(InitialAdminService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordHasher: PasswordHasher,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /**
   * 创建初始管理员，密码哈希取 `ADMIN_PASSWORD_HASH`，登录后不须修改密码。管理员已存在时什么也不做，也不读
   * `ADMIN_PASSWORD_HASH`。多个实例同时启动时只有一个创建成功，也只有它记日志。
   *
   * @throws {Error} 管理员不存在，而 `ADMIN_PASSWORD_HASH` 没有设置、不是密码哈希，或不是按当前参数计算的：应用启动
   *   失败。
   */
  async onApplicationBootstrap(): Promise<void> {
    if (await this.usersService.existsByUsername(ADMIN_USERNAME)) {
      return;
    }
    const passwordHash = this.config.get("ADMIN_PASSWORD_HASH", { infer: true });
    if (passwordHash === undefined) {
      throw new Error(
        `没有管理员 ${ADMIN_USERNAME}，须设置 ADMIN_PASSWORD_HASH，用 pnpm cli hash-password 生成`,
      );
    }
    // 不是密码哈希时 needsRehash() 也为真：误填明文时启动失败，不会创建一个谁也登不上的管理员。
    if (this.passwordHasher.needsRehash(passwordHash)) {
      throw new Error(
        "ADMIN_PASSWORD_HASH 不是按当前参数计算的密码哈希，用 pnpm cli hash-password 生成",
      );
    }
    const admin = await this.usersService.create({
      username: ADMIN_USERNAME,
      passwordHash,
      passwordChangeRequired: false,
    });
    if (admin !== undefined) {
      this.logger.log(`已创建管理员 ${ADMIN_USERNAME}，密码哈希取自 ADMIN_PASSWORD_HASH`);
    }
  }
}
