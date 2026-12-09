import { randomBytes } from "node:crypto";

import { newPasswordSchema } from "./auth.schemas.ts";

/** 生成次数的上限。按现行规则，连续 100 次都不符合的概率约 10⁻³²。 */
const MAX_ATTEMPTS = 100;

/**
 * 随机生成符合设置密码规则（{@link newPasswordSchema}）的密码：18 个随机字节的 base64url 编码，24 位英文字母、数字、
 * `-` 与 `_`。不符合规则时重新生成，约一半的结果缺少符号。
 *
 * @throws {Error} 连续 {@link MAX_ATTEMPTS} 次都不符合规则：规则改得与生成方式不兼容，如限定的符号不含 `-` 与 `_`，或最短长度超过 24。
 *   不设上限时，这种情况下同步的循环不会结束，命令卡住。
 */
export function randomPassword(): string {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const password = randomBytes(18).toString("base64url");
    if (newPasswordSchema.safeParse(password).success) {
      return password;
    }
  }
  throw new Error(
    "随机生成的密码都不符合设置密码的规则，按 newPasswordSchema 修改 randomPassword() 的生成方式",
  );
}
