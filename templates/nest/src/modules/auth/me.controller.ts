import { CurrentUser, type TokenPair } from "@nestjs/authentication";
import { Body, Controller, Get, HttpCode, Post } from "@nestjs/common";

import { ResponseSchema } from "#/core/http/response-schema.decorator.ts";
import type { User } from "#/database/schema/users.ts";
import { userResponseSchema } from "#/modules/users/users.schemas.ts";

import { type ChangePasswordDto, changePasswordSchema, tokenPairSchema } from "./auth.schemas.ts";
import { AuthService } from "./auth.service.ts";
import { CredentialsService } from "./credentials.service.ts";
import { AllowBeforePasswordChange } from "./password-change.guard.ts";

/**
 * 当前用户与修改密码，见 README 的「登录与令牌」。放在 auth 模块：修改密码要用 {@link CredentialsService} 与
 * {@link AuthService}，放在 users 模块会使两个模块相互导入，见 README 的「与 Nest 文档示例的不同」。
 */
@Controller("me")
export class MeController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly authService: AuthService,
  ) {}

  @Get()
  @AllowBeforePasswordChange()
  @ResponseSchema(userResponseSchema)
  me(@CurrentUser() user: User): User {
    return user;
  }

  // 成功时返回带新会话版本的令牌，此前签发的令牌（包括发出这次请求的设备上的）都不能再认证与刷新。签发新令牌失败时
  // 返回 500，密码已经修改，要用新密码重新登录。
  @Post("password")
  @HttpCode(200)
  @AllowBeforePasswordChange()
  @ResponseSchema(tokenPairSchema)
  async changePassword(
    @CurrentUser("id") userId: string,
    @Body({ schema: changePasswordSchema }) body: ChangePasswordDto,
  ): Promise<TokenPair> {
    const user = await this.credentialsService.changePassword(
      userId,
      body.currentPassword,
      body.newPassword,
    );
    return this.authService.issue(user);
  }
}
