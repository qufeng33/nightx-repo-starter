import { Public, type TokenPair, TokenService } from "@nestjs/authentication";
import { Body, Controller, HttpCode, Post, UnauthorizedException } from "@nestjs/common";

import { ResponseSchema } from "#/core/http/response-schema.decorator.ts";

import {
  type RefreshTokenDto,
  type SignInDto,
  refreshTokenSchema,
  signInSchema,
  tokenPairSchema,
} from "./auth.schemas.ts";
import { AuthService } from "./auth.service.ts";
import { CredentialsService } from "./credentials.service.ts";

/**
 * 签发、刷新与吊销令牌，写法同 Nest 文档的教程 Build a REST API with JWT authentication 中的 `AuthController`，见 README
 * 的「登录与令牌」。
 */
@Public()
@Controller("auth")
export class AuthController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  @Post("token")
  @HttpCode(200)
  @ResponseSchema(tokenPairSchema)
  async token(@Body({ schema: signInSchema }) body: SignInDto): Promise<TokenPair> {
    const user = await this.credentialsService.verify(body.username, body.password);
    if (!user) {
      throw new UnauthorizedException("用户名或密码错误");
    }
    return this.authService.issue(user);
  }

  // 未知、过期或已用过的刷新令牌返回 401，令牌族的会话版本不是用户当前的也是；已用过的令牌再次出现时，认证库吊销它所在
  // 的整个令牌族。
  @Post("token/refresh")
  @HttpCode(200)
  @ResponseSchema(tokenPairSchema)
  refresh(@Body({ schema: refreshTokenSchema }) body: RefreshTokenDto): Promise<TokenPair> {
    return this.authService.refresh(body.refreshToken);
  }

  // 吊销刷新令牌所在的令牌族，即在这台设备上登出。未知的令牌也返回 204，同 RFC 7009：未知的令牌与吊销成功的回答
  // 相同（RFC 规定为 200）。
  @Post("token/revoke")
  @HttpCode(204)
  async revoke(@Body({ schema: refreshTokenSchema }) body: RefreshTokenDto): Promise<void> {
    await this.tokenService.revoke(body.refreshToken);
  }
}
