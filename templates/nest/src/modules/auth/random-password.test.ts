import { expect, test } from "vite-plus/test";

import { newPasswordSchema } from "./auth.schemas.ts";
import { randomPassword } from "./random-password.ts";

// 单次生成约一半缺少符号，生成多次才能发现不检查规则的实现。
test("生成的密码都符合设置密码的规则，互不相同", () => {
  const passwords = Array.from({ length: 100 }, randomPassword);

  for (const password of passwords) {
    expect(newPasswordSchema.safeParse(password).success, password).toBe(true);
  }
  expect(new Set(passwords).size).toBe(passwords.length);
});
