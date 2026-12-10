import { Injectable } from "@nestjs/common";

import type { User } from "#/database/schema/users.ts";

import {
  type CreateUserValues,
  type UserCredentials,
  UsersRepository,
} from "./users.repository.ts";

/**
 * users 模块对其他模块提供的操作，模块只导出这个服务，见 README 的「目录结构」。除校验密码用的方法外，返回的都是
 * 不含密码哈希的 {@link User}。
 */
@Injectable()
export class UsersService {
  constructor(private readonly usersRepository: UsersRepository) {}

  /**
   * 创建用户，用户名已存在时什么也不做。多个进程同时创建同一用户名时只有一个成功。
   *
   * @returns 创建的用户；用户名已存在时为 `undefined`。
   */
  create(values: CreateUserValues): Promise<User | undefined> {
    return this.usersRepository.create(values);
  }

  /** id 为 `id` 的用户；没有这个用户时为 `undefined`。 */
  findOne(id: string): Promise<User | undefined> {
    return this.usersRepository.findOne(id);
  }

  /** id 为 `id` 的用户与密码哈希；没有这个用户时为 `undefined`。 */
  findCredentials(id: string): Promise<UserCredentials | undefined> {
    return this.usersRepository.findCredentials(id);
  }

  /** 用户名为 `username` 的用户与密码哈希；没有这个用户时为 `undefined`。 */
  findCredentialsByUsername(username: string): Promise<UserCredentials | undefined> {
    return this.usersRepository.findCredentialsByUsername(username);
  }

  /** 用户名为 `username` 的用户是否存在。 */
  existsByUsername(username: string): Promise<boolean> {
    return this.usersRepository.existsByUsername(username);
  }

  /** 把密码哈希换成同一密码按当前参数计算的哈希，会话版本不变。 */
  updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    return this.usersRepository.updatePasswordHash(id, passwordHash);
  }

  /**
   * 修改密码：同一条语句写入新的密码哈希、递增会话版本、清除须先修改密码的标记。
   *
   * @returns 修改后的用户；没有这个用户时为 `undefined`。
   */
  changePassword(id: string, passwordHash: string): Promise<User | undefined> {
    return this.usersRepository.changePassword(id, passwordHash);
  }

  /**
   * 重置密码：同一条语句写入新的密码哈希、递增会话版本、设置须先修改密码的标记。
   *
   * @returns 重置后的用户；没有这个用户时为 `undefined`。
   */
  resetPassword(username: string, passwordHash: string): Promise<User | undefined> {
    return this.usersRepository.resetPassword(username, passwordHash);
  }
}
