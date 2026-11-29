import { describe, expect, test } from "vite-plus/test";
import { createAppConfig } from "./app-config.ts";

describe("createAppConfig", () => {
  test("未设置或设为空字符串时使用默认值", () => {
    for (const environment of [{}, { PORT: "", TRUST_PROXY: "" }]) {
      expect(createAppConfig(environment)).toEqual({ port: 3000, trustProxy: false });
    }
  });

  test.for(["abc", "-1", "65536", "80.5"])("PORT=%s 时报错并指出变量名", (value) => {
    expect(() => createAppConfig({ PORT: value })).toThrow(/PORT/);
  });
});
