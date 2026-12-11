import { describe, expect, test } from "vite-plus/test";

import { envSchema, validateEnv } from "./env.validation.ts";

// 没有默认值的变量。
const required = {
  DATABASE_HOST: "localhost",
  DATABASE_USER: "app",
  DATABASE_PASSWORD: "password",
  DATABASE_NAME: "app",
  JWT_SECRET: "test-jwt-secret",
};

describe("validateEnv", () => {
  test("未设置时使用默认值", () => {
    expect(validateEnv(required)).toEqual({
      ...required,
      PORT: 3000,
      LOG_LEVEL: "log",
      DATABASE_PORT: 5432,
      DATABASE_SSL: "disable",
    });
  });

  test("没有默认值的变量未设置时逐个报出", () => {
    const lines = Object.keys(required).map((name) => `${name}: 未设置`);
    expect(() => validateEnv({})).toThrow(`环境变量无效：\n${lines.join("\n")}`);
  });

  // 遍历全部变量，新加的变量也受检：字符串变量漏写 `.min(1)` 时，空字符串会被当作合法值。
  test.for(Object.keys(envSchema.shape))("%s 为空字符串时报错", (name) => {
    expect(() => validateEnv({ ...required, [name]: "" })).toThrow(`${name}: 不能为空`);
  });

  test.for(["0", "65535"])("PORT=%s 转换为数值", (value) => {
    expect(validateEnv({ ...required, PORT: value }).PORT).toBe(Number(value));
  });

  test.for(["abc", "-1", "65536", "80.5", " ", "0x50", "8e1"])(
    "PORT=%s 时报错并指出变量名",
    (value) => {
      expect(() => validateEnv({ ...required, PORT: value })).toThrow(/^环境变量无效：\nPORT: /);
    },
  );

  test.for(["1", "65535"])("DATABASE_PORT=%s 转换为数值", (value) => {
    expect(validateEnv({ ...required, DATABASE_PORT: value }).DATABASE_PORT).toBe(Number(value));
  });

  // 驱动把端口 0 当作没传，改连 PGPORT 或 5432 上的数据库，migrate 命令会在那里执行迁移。
  test.for(["0", "65536", "abc"])("DATABASE_PORT=%s 时报错并指出变量名", (value) => {
    expect(() => validateEnv({ ...required, DATABASE_PORT: value })).toThrow(
      /^环境变量无效：\nDATABASE_PORT: /,
    );
  });

  // 设成 fatal 时 error 级别的日志不输出，配置错误也看不到。
  test("LOG_LEVEL 不能设为 fatal", () => {
    expect(() => validateEnv({ ...required, LOG_LEVEL: "fatal" })).toThrow(
      /^环境变量无效：\nLOG_LEVEL: /,
    );
  });

  test("错误信息不含变量的值", () => {
    expect(() => validateEnv({ ...required, PORT: "secret-value" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("secret-value") }),
    );
  });
});
