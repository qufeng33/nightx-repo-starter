import { z } from "zod";

const environmentSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
  TRUST_PROXY: z.string().optional(),
});

type Environment = z.infer<typeof environmentSchema>;

/** 校验后的配置，按类型注入。 */
export class AppConfig {
  /** 监听的端口；0 表示由系统分配。 */
  readonly port: number;
  /**
   * 可信代理的地址、网段或 `loopback` 等名称，逗号分隔，交给 NodeAdapter 的 `trustProxy`；
   * `false` 表示不信任任何代理，`req.ip` 是直接连接的地址。值无效时创建 NodeAdapter 失败。
   */
  readonly trustProxy: string | false;

  constructor(environment: Environment) {
    this.port = environment.PORT;
    this.trustProxy = environment.TRUST_PROXY ?? false;
  }
}

/**
 * 校验环境变量。值为空字符串的变量视为未设置：否则 `.env` 中的 `PORT=` 会被转成端口 0。
 * 值无效时抛出的错误列出每个出错的变量名。
 */
export function createAppConfig(environment: NodeJS.ProcessEnv): AppConfig {
  const result = environmentSchema.safeParse(
    Object.fromEntries(Object.entries(environment).filter(([, value]) => value !== "")),
  );
  if (!result.success) {
    throw new Error(`环境变量无效：\n${z.prettifyError(result.error)}`);
  }
  return new AppConfig(result.data);
}
