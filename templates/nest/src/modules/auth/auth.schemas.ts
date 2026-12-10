import { z } from "zod";

/**
 * 密码共用的规则：按 NFKC 规范化后检查，最多 128 位。认证库的 `PasswordHasher` 计算与校验哈希之前同样按 NFKC
 * 规范化，写法不同而规范化后相同的输入是同一个密码。
 */
const passwordSchema = z.string().normalize("NFKC").max(128, "密码最多 128 位");

/**
 * 设置密码的规则：在 {@link passwordSchema} 之上，至少 10 位，只能是英文字母、数字与英文符号（空格以外的 ASCII 可
 * 打印字符），大写字母、小写字母、数字与符号四类都要有。理由见 README 的「登录与令牌」。
 */
export const newPasswordSchema = passwordSchema
  .min(10, "密码至少 10 位")
  .regex(/^[\x21-\x7E]*$/, "密码只能包含英文字母、数字与英文符号")
  .regex(/[A-Z]/, "密码必须包含大写字母")
  .regex(/[a-z]/, "密码必须包含小写字母")
  .regex(/\d/, "密码必须包含数字")
  // 字符已限于 ASCII 可打印字符，字母与数字以外的就是符号。
  .regex(/[^A-Za-z\d]/, "密码必须包含符号");

/**
 * `POST /api/auth/token` 的请求体。密码不套用设置密码的规则：规则收紧之前设置的密码仍能登录。空密码不可能正确（认证库
 * 拒绝为空密码计算哈希），在查询用户之前以 400 拒绝。
 */
export const signInSchema = z.object({
  username: z.string(),
  password: passwordSchema.min(1, "密码不能为空"),
});
export type SignInDto = z.infer<typeof signInSchema>;

/** `POST /api/auth/token/refresh` 与 `POST /api/auth/token/revoke` 的请求体。 */
export const refreshTokenSchema = z.object({ refreshToken: z.string() });
export type RefreshTokenDto = z.infer<typeof refreshTokenSchema>;

/** 签发、刷新令牌与修改密码的响应体，即认证库的 `TokenPair`。`expiresIn` 是访问令牌的有效秒数。 */
export const tokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number(),
});

/** `POST /api/me/password` 的请求体。新密码不能与当前密码相同：须先修改密码的用户不能把当前密码原样设回。 */
export const changePasswordSchema = z
  .object({
    currentPassword: passwordSchema,
    newPassword: newPasswordSchema,
  })
  .refine((body) => body.newPassword !== body.currentPassword, {
    error: "新密码不能与当前密码相同",
    path: ["newPassword"],
  });
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;
