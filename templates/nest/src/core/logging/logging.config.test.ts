import { describe, expect, test } from "vite-plus/test";

import { startupLogLevels } from "./logging.config.ts";

describe("startupLogLevels", () => {
  // 原值照传时，fatal 只启用 fatal，配置错误不输出；info 等 pino 的级别名使 Nest 的 filterLogLevels()
  // 在配置校验之前抛出英文错误。
  test.for(["fatal", "info"])("LOG_LEVEL=%s 无效时，级别与未设置时相同", (value) => {
    expect(startupLogLevels(value)).toEqual(startupLogLevels(undefined));
  });
});
