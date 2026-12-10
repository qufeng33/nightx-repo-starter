import { describe, expect, test } from "vite-plus/test";

import { changePasswordSchema, newPasswordSchema, signInSchema } from "./auth.schemas.ts";

/** `newPasswordSchema` 对 `value` 报出的消息，符合规则时为空。 */
function violatedRules(value: string): string[] {
  const result = newPasswordSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe("newPasswordSchema", () => {
  test.for([
    ["Short-1", "密码至少 10 位"],
    [`Password-1${"x".repeat(119)}`, "密码最多 128 位"],
    ["Pass-word-中文-1", "密码只能包含英文字母、数字与英文符号"],
    ["Pass word-1", "密码只能包含英文字母、数字与英文符号"],
    ["password-lower-1", "密码必须包含大写字母"],
    ["PASSWORD-UPPER-1", "密码必须包含小写字母"],
    ["Password-no-digit", "密码必须包含数字"],
    ["Password1NoSymbol", "密码必须包含符号"],
  ] as const)("%s：%s", ([value, message]) => {
    expect(violatedRules(value)).toEqual([message]);
  });

  test("四类字符都有的 10 位与 128 位密码符合规则", () => {
    expect(violatedRules("Password-1")).toEqual([]);
    expect(violatedRules(`Password-1${"x".repeat(118)}`)).toEqual([]);
  });

  // 认证库计算哈希前同样按 NFKC 规范化，全角字符与对应的半角字符是同一个密码。
  test("按 NFKC 规范化后检查，结果是规范化后的密码", () => {
    expect(newPasswordSchema.parse("Ｐａｓｓｗｏｒｄ－１")).toBe("Password-1");
  });
});

describe("changePasswordSchema", () => {
  test("新密码与当前密码相同时报错", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "Password-1",
      newPassword: "Password-1",
    });
    expect(result.error?.issues).toMatchObject([
      { path: ["newPassword"], message: "新密码不能与当前密码相同" },
    ]);
  });
});

describe("signInSchema", () => {
  // 规则收紧之前设置的密码仍要能登录。
  test("密码不检查设置密码的规则", () => {
    expect(signInSchema.parse({ username: "user", password: "short" })).toEqual({
      username: "user",
      password: "short",
    });
  });
});
