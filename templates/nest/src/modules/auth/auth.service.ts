import { RefreshTokenError, type TokenPair, TokenService } from "@nestjs/authentication";
import { Injectable } from "@nestjs/common";

import type { User } from "#/database/schema/users.ts";
import { UsersService } from "#/modules/users/users.service.ts";

/**
 * 令牌的声明中的会话版本是否是用户当前的。修改密码递增会话版本，此前签发的令牌随之失效：认证访问令牌（`JwtAuth`）
 * 与刷新令牌（{@link AuthService.refresh}）都按它判断。
 */
export function isCurrentSession(
  user: Pick<User, "sessionVersion">,
  claims: Record<string, unknown>,
): boolean {
  return claims.sessionVersion === user.sessionVersion;
}

/**
 * 签发与刷新令牌，签发时把会话版本写进令牌族的声明，刷新时比较。Nest 文档由控制器直接调用 `TokenService`；签发令牌都
 * 要经这里，直接用 `TokenService.issue()` 签发的令牌没有会话版本，不能通过认证。
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly tokenService: TokenService,
  ) {}

  /**
   * 签发令牌，用于以密码登录与修改密码之后：两者都校验了密码，`amr` 记为密码登录，同 Nest 文档。`sessionVersion` 随
   * 令牌族保存，刷新出的访问令牌也带着它。
   *
   * @param user 校验密码时读出的用户，或修改密码后读出的用户。签发的令牌带着它的会话版本：修改密码后传入修改前读出
   *   的用户时，令牌一签发就不能通过认证。
   */
  issue(user: User): Promise<TokenPair> {
    return this.tokenService.issue(user.id, {
      method: "password",
      claims: { amr: ["pwd"], sessionVersion: user.sessionVersion },
    });
  }

  /**
   * 用刷新令牌换新的令牌，同 `TokenService.refresh()`。令牌族的会话版本不是用户当前的时拒绝，与认证访问令牌的规则
   * 一致：修改密码后，此前签发的刷新令牌由此失效，不另行吊销。
   *
   * @throws {RefreshTokenError} 刷新令牌未知、过期、已用过或已吊销，或令牌族的会话版本不是用户当前的。
   */
  refresh(refreshToken: string): Promise<TokenPair> {
    return this.tokenService.refresh(refreshToken, {
      // 在保存后继令牌、用掉这个令牌之前调用，抛出的错误原样交给调用方。
      claims: async (claims, userId) => {
        const user = await this.usersService.findOne(userId);
        if (user === undefined || !isCurrentSession(user, claims)) {
          throw new RefreshTokenError("invalid");
        }
        return claims;
      },
    });
  }
}
