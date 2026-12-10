import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from "@nestjs/authentication";
import { Injectable } from "@nestjs/common";

import type { User } from "#/database/schema/users.ts";
import { UsersService } from "#/modules/users/users.service.ts";

import { isCurrentSession } from "./auth.service.ts";

/** 以 `Authorization: Bearer` 中的访问令牌认证请求，写法同 Nest 文档 Authentication 的 `JwtAuth`。 */
@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    private readonly usersService: UsersService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  // 签名、期限等由认证库校验通过后调用。每个请求读一次用户，取当前状态；令牌中的会话版本与用户当前的不同时认证失败：
  // 修改密码递增会话版本，此前签发的访问令牌在下一个请求失效，不必等到过期。
  protected override async validate(claims: JwtClaims): Promise<User | null> {
    const user = claims.sub === undefined ? undefined : await this.usersService.findOne(claims.sub);
    return user !== undefined && isCurrentSession(user, claims) ? user : null;
  }
}
