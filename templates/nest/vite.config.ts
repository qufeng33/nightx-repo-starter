import { defineConfig } from "vite-plus";

// 格式化、lint 与类型检查配置。pnpm check 运行 vp check，按这份配置检查整个项目。
export default defineConfig({
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
