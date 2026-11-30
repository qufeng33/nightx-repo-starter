import { z } from "zod";

/**
 * 应用读取的全部环境变量。新加变量写在这里；字符串变量写 `.min(1)` 或更严格的规则，空字符串才会报错。
 * 自定义的错误消息不要写入变量的值：{@link validateEnv} 原样输出消息。
 */
export const envSchema = z.object({
  // 只接受十进制数字：z.coerce.number() 会把空白转成 0，把 0x50、8e1 转成 80。
  PORT: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().max(65_535)).default(3000),
  // 输出这一级及以上的日志，取值是 Nest 的级别名。不含 fatal：error 级别的日志（如配置错误）总要输出。
  LOG_LEVEL: z.enum(["verbose", "debug", "log", "warn", "error"]).default("log"),
});

/** 校验后的环境变量。读取时注入 `ConfigService<EnvironmentVariables, true>`，`get()` 才按变量名检查类型。 */
export type EnvironmentVariables = z.infer<typeof envSchema>;

// 只用于环境变量的校验：未设置与空字符串单独说明，其余用 zod 的全局消息（中文，见 core/validation/zod-locale.ts）。
const envErrorMap: z.core.$ZodErrorMap = (issue) => {
  if (issue.code === "invalid_type" && issue.input === undefined) return "未设置";
  if (issue.input === "") return "不能为空";
  return undefined;
};

/**
 * `ConfigModule.forRoot()` 的 `validate`：校验环境变量，返回只含 {@link envSchema} 中变量的结果。
 * 值无效时抛出错误，逐行列出变量名与原因，不含变量的值。
 */
export function validateEnv(environment: Record<string, unknown>): EnvironmentVariables {
  const result = envSchema.safeParse(environment, { error: envErrorMap });
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`环境变量无效：\n${lines.join("\n")}`);
  }
  return result.data;
}
