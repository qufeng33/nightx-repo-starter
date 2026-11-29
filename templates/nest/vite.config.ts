import { defineConfig } from "vite-plus";

// 格式化、lint、类型检查、测试与打包配置。pnpm check 运行 vp check，按这份配置检查整个项目。
export default defineConfig({
  fmt: {},
  lint: {
    // 写了 plugins 就替换默认的插件，所以列上默认的 unicorn、typescript、oxc，再加 import。
    plugins: ["unicorn", "typescript", "oxc", "import"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // 循环导入时装饰器元数据在类定义之前引用它，模块加载时抛出 ReferenceError，forwardRef() 也避免不了。
      "import/no-cycle": "error",
      "typescript/no-floating-promises": "error",
      // 相对导入写源文件的真实后缀 .ts，与 Node.js 直接运行 TypeScript 时的要求一致。
      "import/extensions": [
        "error",
        "always",
        {
          ignorePackages: true,
          js: "never",
          jsx: "never",
          mjs: "never",
          cjs: "never",
          ts: "always",
          tsx: "always",
        },
      ],
    },
    overrides: [
      {
        // core 放横切的基础设施，供 modules 使用，反过来导入就形成双向依赖。
        files: ["src/core/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                { regex: "^(\\.\\./)+modules/", message: "src/core 不能导入 src/modules" },
              ],
            },
          ],
        },
      },
    ],
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    // 与 main.ts 一样先设置 zod 的中文消息。
    setupFiles: ["src/core/validation/zod-locale.ts"],
  },
  pack: {
    entry: ["src/main.ts"],
    sourcemap: true,
  },
});
