import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import type { User } from "#/database/schema/users.ts";

const allowBeforePasswordChange = Reflector.createDecorator<true>();

/**
 * 标注用户须先修改密码时仍能访问的处理方法，见 {@link PasswordChangeGuard}。只能标在方法上，标在控制器上时编译报错：
 * 同一控制器中以后新加的路由默认仍受限。
 */
export function AllowBeforePasswordChange(): MethodDecorator {
  return allowBeforePasswordChange(true);
}

/**
 * 用户须先修改密码时，以 403 拒绝处理方法没有标注 {@link AllowBeforePasswordChange} 的路由，响应体的 `errorCode` 为
 * `password_change_required`。读取认证守卫设置的 `request.user`，要排在认证守卫之后；没有当前用户的请求，包括
 * `@Public()` 的路由，不受影响。
 */
@Injectable()
export class PasswordChangeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest<{ user?: User | null }>();
    if (user?.passwordChangeRequired !== true) {
      return true;
    }
    // 没有标注时读到 undefined，get() 的返回类型不含它。
    const allowed: true | undefined = this.reflector.get(
      allowBeforePasswordChange,
      context.getHandler(),
    );
    if (allowed === undefined) {
      throw new ForbiddenException("须先修改密码", { errorCode: "password_change_required" });
    }
    return true;
  }
}
