import { z } from "zod";

/**
 * 接口返回的用户。`z.object()` 去掉未声明的属性：`User` 的会话版本、时间戳等只供服务端使用的字段不返回，新加的列要
 * 在这里声明才会返回。
 */
export const userResponseSchema = z.object({
  id: z.string(),
  username: z.string(),
  // 为真时须先修改密码，其他接口返回 403，见 README 的「登录与令牌」。
  passwordChangeRequired: z.boolean(),
});
