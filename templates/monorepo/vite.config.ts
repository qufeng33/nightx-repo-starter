import { defineConfig } from "vite-plus";

// 全仓共用的格式化、lint 与类型检查配置。根目录的 pnpm check 运行一次 vp check，按这份配置检查所有包和根目录文件；包级差异写进 overrides，不在包内配置 lint、fmt。
export default defineConfig({
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
