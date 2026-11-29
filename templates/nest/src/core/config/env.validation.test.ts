import { describe, expect, test } from "vite-plus/test";
import { envSchema, validateEnv } from "./env.validation.ts";

describe("validateEnv", () => {
  test("未设置时使用默认值", () => {
    expect(validateEnv({})).toEqual({ PORT: 3000 });
  });

  // 遍历全部变量，新加的变量也受检：字符串变量漏写 `.min(1)` 时，空字符串会被当作合法值。
  test.for(Object.keys(envSchema.shape))("%s 为空字符串时报错", (name) => {
    expect(() => validateEnv({ [name]: "" })).toThrow(`${name}: 不能为空`);
  });

  test.for(["0", "65535"])("PORT=%s 转换为数值", (value) => {
    expect(validateEnv({ PORT: value })).toEqual({ PORT: Number(value) });
  });

  test.for(["abc", "-1", "65536", "80.5", " ", "0x50", "8e1"])(
    "PORT=%s 时报错并指出变量名",
    (value) => {
      expect(() => validateEnv({ PORT: value })).toThrow(/^环境变量无效：\nPORT: /);
    },
  );

  test("错误信息不含变量的值", () => {
    expect(() => validateEnv({ PORT: "secret-value" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("secret-value") }),
    );
  });
});
