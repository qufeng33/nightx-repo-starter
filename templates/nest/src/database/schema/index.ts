// 全部的表，每张表一个文件，新加的表在这里导出。drizzle-kit 按这里生成迁移，relations.ts 按这里定义关系。改动表结构后
// 运行 pnpm db:generate 生成迁移文件。
export { refreshTokens } from "./refresh-tokens.ts";
export { users } from "./users.ts";
