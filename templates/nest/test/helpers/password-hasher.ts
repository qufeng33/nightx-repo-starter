import { PasswordHasher } from "@nestjs/authentication";

/**
 * 测试用的密码哈希器，同 Nest 文档 Authentication 的「Testing」：默认参数下每次计算哈希约 128 MiB 内存，测试降低成本。
 * `app` 夹具以它替换应用的 `PasswordHasher`，测试数据的密码哈希也用它计算：参数相同，登录时不按当前参数重新计算。
 */
export const testPasswordHasher = new PasswordHasher({ logN: 10 });
