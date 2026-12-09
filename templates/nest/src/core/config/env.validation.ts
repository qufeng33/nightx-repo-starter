import type { ConfigModuleOptions } from "@nestjs/config";
import { z } from "zod";

// 端口只接受十进制数字：z.coerce.number() 会把空白转成 0，把 0x50、8e1 转成 80。
const port = z.string().regex(/^\d+$/).transform(Number);

/** 连接数据库的环境变量，应用与 migrate 命令都读取。 */
const databaseEnvSchema = z.object({
  DATABASE_HOST: z.string().min(1),
  // 不接受 0：驱动把 0 当作没传，改用 PGPORT 环境变量或 5432，会连到别的数据库。
  DATABASE_PORT: port.pipe(z.number().min(1).max(65_535)).default(5432),
  DATABASE_USER: z.string().min(1),
  DATABASE_PASSWORD: z.string().min(1),
  DATABASE_NAME: z.string().min(1),
  // 取值同 libpq 的 sslmode：verify-ca 校验证书，verify-full 还校验主机名，require 加密但不校验证书。
  DATABASE_SSL: z.enum(["disable", "require", "verify-ca", "verify-full"]).default("disable"),
});

/**
 * 应用读取的全部环境变量。新加变量写在这里，连接数据库的写在 {@link databaseEnvSchema}；字符串变量写 `.min(1)` 或更
 * 严格的规则，空字符串才会报错。自定义的错误消息不要写入变量的值：{@link validateEnv} 原样输出消息。
 */
export const envSchema = z.object({
  // 0 表示由系统分配端口。
  PORT: port.pipe(z.number().max(65_535)).default(3000),
  // 输出这一级及以上的日志，取值是 Nest 的级别名。不含 fatal：error 级别的日志（如配置错误）总要输出。
  LOG_LEVEL: z.enum(["verbose", "debug", "log", "warn", "error"]).default("log"),
  ...databaseEnvSchema.shape,
  // 签名访问令牌的 HS256 密钥。至少 32 字节，由认证库在启动时检查。
  JWT_SECRET: z.string().min(1),
  // 初始管理员的密码哈希，只在创建初始管理员时读取，那时检查它是否按当前参数计算，见
  // modules/auth/initial-admin.service.ts。
  ADMIN_PASSWORD_HASH: z.string().min(1).optional(),
});

/** 校验后的环境变量。读取时注入 `ConfigService<EnvironmentVariables, true>`，`get()` 才按变量名检查类型。 */
export type EnvironmentVariables = z.infer<typeof envSchema>;

/** 校验后的连接数据库的环境变量。 */
export type DatabaseEnvironment = z.infer<typeof databaseEnvSchema>;

// 只用于环境变量的校验：未设置与空字符串单独说明，其余用 zod 的全局消息（中文，见 core/validation/zod-locale.ts）。
const envErrorMap: z.core.$ZodErrorMap = (issue) => {
  if (issue.code === "invalid_type" && issue.input === undefined) return "未设置";
  if (issue.input === "") return "不能为空";
  return undefined;
};

// 返回只含 schema 中变量的结果。值无效时抛出错误，逐行列出变量名与原因，不含变量的值。
function parse<S extends z.ZodObject>(schema: S, environment: Record<string, unknown>): z.infer<S> {
  const result = schema.safeParse(environment, { error: envErrorMap });
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`环境变量无效：\n${lines.join("\n")}`);
  }
  return result.data;
}

/**
 * `ConfigModule.forRoot()` 的 `validate`：校验环境变量，返回只含 {@link envSchema} 中变量的结果。
 * 值无效时抛出错误，逐行列出变量名与原因，不含变量的值。
 */
export function validateEnv(environment: Record<string, unknown>): EnvironmentVariables {
  return parse(envSchema, environment);
}

/**
 * 应用与命令创建根模块时交给 `ConfigModule.forRoot()` 的选项：用 {@link validateEnv} 校验进程的环境变量，不读 `.env`
 * 文件。`.env` 由脚本的 `--env-file-if-exists` 读入进程的环境变量。
 */
export const processEnvConfig: ConfigModuleOptions = { ignoreEnvFile: true, validate: validateEnv };

/**
 * 只校验连接数据库的环境变量，供只连数据库、不创建 Nest 应用的命令使用，如 `migrate`：它不需要应用的其他变量（如
 * `JWT_SECRET`）。错误信息同 {@link validateEnv}。
 */
export function validateDatabaseEnv(environment: Record<string, unknown>): DatabaseEnvironment {
  return parse(databaseEnvSchema, environment);
}
