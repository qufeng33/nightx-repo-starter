import { defineConfig } from "drizzle-kit";

// drizzle-kit 的配置。只用 generate 按表结构生成迁移文件，所以不写连接参数；迁移由 migrate 命令执行，
// 见 README 的「数据库」。
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/database/schema/index.ts",
  out: "./drizzle",
});
