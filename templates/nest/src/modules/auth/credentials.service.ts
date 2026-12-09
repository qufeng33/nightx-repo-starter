import { PasswordHasher } from "@nestjs/authentication";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";

import type { User } from "#/database/schema/users.ts";
import { UsersService } from "#/modules/users/users.service.ts";

import { randomPassword } from "./random-password.ts";

/** 校验、修改与重置密码，前两者的写法同 Nest 文档 Authentication 的 `CredentialsService`。 */
@Injectable()
export class CredentialsService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /**
   * 校验用户名与密码。存储的哈希用的参数与当前配置不同时，按当前参数重新计算并写入。
   *
   * @returns 用户；用户名不存在与密码错误都为 `null`，不作区分。
   */
  async verify(username: string, password: string): Promise<User | null> {
    const found = await this.usersService.findCredentialsByUsername(username);
    // 用户名不存在时也调用 verify()：它校验一个按当前参数计算的假哈希，查不到用户时不提前返回，响应时间不暴露用户名
    // 是否存在。调低哈希参数后，按旧参数计算的哈希在重新计算之前校验得更慢，这个差异掩盖不了，见 verify() 的文档。
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || found === undefined) {
      return null;
    }
    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.usersService.updatePasswordHash(
        found.user.id,
        await this.passwordHasher.hash(password),
      );
    }
    return found.user;
  }

  /**
   * 修改用户 `userId` 的密码。新密码与递增的会话版本一同写入，此前签发的令牌随之失效，包括当前请求带的，要再签发新的
   * 令牌（`AuthService.issue()`）。
   *
   * @returns 修改后的用户。
   * @throws {BadRequestException} 当前密码错误，或没有这个用户；密码不变。
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<User> {
    const found = await this.usersService.findCredentials(userId);
    const valid = await this.passwordHasher.verify(currentPassword, found?.passwordHash);
    if (!valid || found === undefined) {
      throw new BadRequestException("当前密码错误");
    }
    const user = await this.usersService.changePassword(
      found.user.id,
      await this.passwordHasher.hash(newPassword),
    );
    if (user === undefined) {
      throw new BadRequestException("当前密码错误");
    }
    return user;
  }

  /**
   * 重置用户 `username` 的密码：随机生成符合设置密码规则的新密码，与递增的会话版本一同写入，并标记须先修改密码。此前
   * 签发的令牌随之失效。
   *
   * @returns 新密码。
   * @throws {NotFoundException} 没有这个用户。
   */
  async resetPassword(username: string): Promise<string> {
    const password = randomPassword();
    const user = await this.usersService.resetPassword(
      username,
      await this.passwordHasher.hash(password),
    );
    if (user === undefined) {
      throw new NotFoundException(`没有用户 ${username}`);
    }
    return password;
  }
}
