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
      // Vitest 按夹具函数第一个参数的解构判断它依赖哪些夹具，没有依赖时按 Vitest 文档写空解构 `{}`。
      "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }],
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
    // 依赖方向是 modules → database → core，反过来导入就形成双向依赖。
    overrides: [
      {
        // core 放横切的基础设施，供 database 与 modules 使用。
        files: ["src/core/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                { regex: "^(\\.\\./)+modules/", message: "src/core 不能导入 src/modules" },
                { regex: "^(\\.\\./)+database/", message: "src/core 不能导入 src/database" },
              ],
            },
          ],
        },
      },
      {
        // database 放连接、迁移与表结构，供 modules 使用。
        files: ["src/database/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                { regex: "^(\\.\\./)+modules/", message: "src/database 不能导入 src/modules" },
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
    projects: [
      // src/ 中的单元测试，不需要 Docker。
      { extends: true, test: { name: "unit", include: ["src/**/*.test.ts"] } },
      // test/ 中启动应用或连接数据库的测试。全局准备用 testcontainers 启动 PostgreSQL，只运行 unit 时不启动。
      {
        extends: true,
        test: {
          name: "integration",
          include: ["test/**/*.test.ts"],
          globalSetup: ["test/helpers/global-setup.ts"],
        },
      },
    ],
  },
  pack: {
    // 应用与迁移两个入口，构建为 dist/main.mjs 与 dist/migrate.mjs。
    entry: ["src/main.ts", "src/migrate.ts"],
    sourcemap: true,
  },
});
