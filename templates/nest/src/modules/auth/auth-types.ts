import type { User } from "#/database/schema/users.ts";

// 向认证库声明用户的类型，写法见 Nest 文档 Authentication 的「Read the current user」。`@CurrentUser()` 的键与
// `AuthenticationContext.user` 因此按 `User` 检查。
declare module "@nestjs/authentication" {
  interface AuthenticationTypes {
    user: User;
  }
}
