import { defineConfig } from "vite-plus";

// 下面两项限制 src/ 的导入，见 lint 的 overrides 中 src/** 一组。src/ 下按目录限制导入的几组都列上它们：同一条规则
// 在后面一组中的选项替换前面一组的，不合并。
const noTestImports = { regex: "^#test/", message: "src/ 不能导入 test/" };
// 写日志用 Nest 的 Logger，不注入 nestjs-pino 的日志器，见 README 的「日志」。它的 Logger 与 Nest 的同名，自动导入时
// 容易选错。
const noPinoLogger = {
  name: "nestjs-pino",
  importNames: ["PinoLogger", "InjectPinoLogger", "Logger"],
  message: "写日志用 @nestjs/common 的 Logger，见 README 的「日志」",
};

// 格式化、lint、类型检查、测试与打包配置。pnpm check 运行 vp check，按这份配置检查整个项目。
export default defineConfig({
  fmt: {
    sortImports: true,
    // drizzle-kit 生成的迁移与快照原样提交，不格式化。
    ignorePatterns: ["drizzle/"],
  },
  lint: {
    // 写了 plugins 就替换默认的插件，所以列上默认的 unicorn、typescript、oxc，再加 import。
    plugins: ["unicorn", "typescript", "oxc", "import"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    // 正确性类的规则默认只报警告，设为错误，与下面逐条开启的规则同级。
    categories: { correctness: "error" },
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // 循环导入时装饰器元数据在类定义之前引用它，模块加载时抛出 ReferenceError，forwardRef() 也避免不了。
      "import/no-cycle": "error",
      // Vitest 按夹具函数第一个参数的解构判断它依赖哪些夹具，没有依赖时按 Vitest 文档写空解构 `{}`。
      "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }],
      // 导入项目中的文件写源文件的真实后缀 .ts，与 Node.js 直接运行 TypeScript 时的要求一致：导入 .ts 文件时省略后缀
      // 报错。写成 .js 也报错（js: "never"）：类型检查按 NodeNext 把它解析到 .ts，直接运行源码时却找不到文件。
      // import type 也检查（checkTypeImports），写法与普通导入一致；这条规则默认跳过它们。
      "import/extensions": [
        "error",
        "always",
        { ignorePackages: true, checkTypeImports: true, js: "never" },
      ],
      // 导入上级目录中的文件用 package.json 的 imports 映射到 src/ 的 #/、映射到 test/ 的 #test/，不写 ../：路径与导入它
      // 的文件在哪里无关，下面按目录限制导入的规则也只需匹配这两种开头的路径。
      "import/no-relative-parent-imports": "error",
      // 以下是 ESLint 与 import 插件的 recommended、typescript-eslint 8.74.0 的 strict-type-checked 与 stylistic-type-checked
      // 中不属于正确性类的规则，正确性类的已由 categories 开启。不开 oxlint 中属于 nursery 类的规则：它们不受语义化版本约束。
      // ESLint recommended。不开 no-redeclare：typescript-eslint 的 eslint-recommended 关掉了它，重复声明由类型检查报告。
      "no-case-declarations": "error",
      "no-empty": "error",
      "no-fallthrough": "error",
      "no-prototype-builtins": "error",
      "no-regex-spaces": "error",
      "no-unexpected-multiline": "error",
      "preserve-caught-error": "error",
      // typescript-eslint 的 eslint-recommended 为 TypeScript 文件另外开启的规则。
      "no-var": "error",
      "prefer-const": "error",
      "prefer-rest-params": "error",
      "prefer-spread": "error",
      // import 插件 recommended。
      "import/no-duplicates": "error",
      "import/no-named-as-default": "error",
      "import/no-named-as-default-member": "error",
      // typescript-eslint strict-type-checked 与 stylistic-type-checked，选项同预设，注释说明的除外。
      "no-array-constructor": "error",
      "no-empty-function": "error",
      "no-useless-constructor": "error",
      "typescript/adjacent-overload-signatures": "error",
      "typescript/array-type": "error",
      "typescript/ban-ts-comment": ["error", { minimumDescriptionLength: 10 }],
      "typescript/ban-tslint-comment": "error",
      "typescript/class-literal-property-style": "error",
      "typescript/consistent-generic-constructors": "error",
      "typescript/consistent-indexed-object-style": "error",
      "typescript/consistent-type-assertions": "error",
      "typescript/consistent-type-definitions": "error",
      "typescript/dot-notation": "error",
      "typescript/no-confusing-non-null-assertion": "error",
      // 箭头函数简写 `() => fn()` 返回 void 调用的结果，意图清楚。
      "typescript/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "typescript/no-deprecated": "error",
      "typescript/no-dynamic-delete": "error",
      "typescript/no-empty-object-type": "error",
      "typescript/no-explicit-any": "error",
      // Nest 的模块是只带装饰器的空类。
      "typescript/no-extraneous-class": ["error", { allowWithDecorator: true }],
      "typescript/no-generated-empty-object-type": "error",
      "typescript/no-inferrable-types": "error",
      "typescript/no-invalid-void-type": "error",
      "typescript/no-misused-promises": "error",
      "typescript/no-mixed-enums": "error",
      "typescript/no-namespace": "error",
      "typescript/non-nullable-type-assertion-style": "error",
      "typescript/no-non-null-asserted-nullish-coalescing": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-require-imports": "error",
      "typescript/no-unnecessary-boolean-literal-compare": "error",
      "typescript/no-unnecessary-template-expression": "error",
      "typescript/no-unnecessary-type-arguments": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/no-unnecessary-type-constraint": "error",
      "typescript/no-unnecessary-type-conversion": "error",
      "typescript/no-unnecessary-type-parameters": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-class-instance-assignment": "error",
      "typescript/no-unsafe-enum-assignment": "error",
      "typescript/no-unsafe-enum-comparison": "error",
      "typescript/no-unsafe-function-type": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/only-throw-error": "error",
      "typescript/prefer-find": "error",
      "typescript/prefer-for-of": "error",
      "typescript/prefer-function-type": "error",
      "typescript/prefer-includes": "error",
      "typescript/prefer-literal-enum-member": "error",
      // 字符串用 `||` 时空串也当作缺失，是有意的写法。
      "typescript/prefer-nullish-coalescing": ["error", { ignorePrimitives: { string: true } }],
      "typescript/prefer-promise-reject-errors": "error",
      "typescript/prefer-reduce-type-parameter": "error",
      "typescript/prefer-regexp-exec": "error",
      "typescript/prefer-return-this-type": "error",
      "typescript/prefer-string-starts-ends-with": "error",
      "typescript/related-getter-setter-pairs": "error",
      "typescript/require-await": "error",
      "typescript/restrict-plus-operands": [
        "error",
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowNumberAndString: false,
          allowRegExp: false,
        },
      ],
      // 数字与布尔值转成字符串的结果确定，允许直接写进模板字符串；其余类型仍要显式转换。
      "typescript/restrict-template-expressions": [
        "error",
        {
          allowAny: false,
          allowBoolean: true,
          allowNever: false,
          allowNullish: false,
          allowNumber: true,
          allowRegExp: false,
        },
      ],
      "typescript/return-await": ["error", "error-handling-correctness-only"],
      "typescript/unified-signatures": "error",
      "typescript/use-unknown-in-catch-callback-variable": "error",
    },
    overrides: [
      {
        // test/ 导入 src/，反过来不行。应用代码导入 test/ 中的文件时，打包把它与它导入的开发依赖（如 @nestjs/testing、
        // testcontainers）打进 dist/，测试专用的设置（如降低了成本的密码哈希器）用在生产中，类型检查与打包都不报错。
        // 同下面两组一样也作用于 src/ 中的单元测试。这一组要在下面两组之前，否则它的选项替换它们的。
        files: ["src/**"],
        rules: {
          "no-restricted-imports": ["error", { paths: [noPinoLogger], patterns: [noTestImports] }],
        },
      },
      {
        // 依赖方向是 modules → database → core，反过来导入就形成双向依赖。core 放横切的基础设施，供 database 与
        // modules 使用。
        files: ["src/core/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              paths: [noPinoLogger],
              patterns: [
                { regex: "^#/modules/", message: "src/core 不能导入 src/modules" },
                { regex: "^#/database/", message: "src/core 不能导入 src/database" },
                noTestImports,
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
              paths: [noPinoLogger],
              patterns: [
                { regex: "^#/modules/", message: "src/database 不能导入 src/modules" },
                noTestImports,
              ],
            },
          ],
        },
      },
      {
        files: ["**/*.test.ts"],
        plugins: ["vitest"],
        rules: {
          // Vitest 插件 recommended 的 17 条。正确性类的 Vitest 规则也由 categories 开启。
          "vitest/expect-expect": "error",
          "vitest/no-commented-out-tests": "error",
          "vitest/no-conditional-expect": "error",
          "vitest/no-disabled-tests": "error",
          "vitest/no-focused-tests": "error",
          "vitest/no-identical-title": "error",
          "vitest/no-import-node-test": "error",
          "vitest/no-interpolation-in-snapshots": "error",
          "vitest/no-mocks-import": "error",
          "vitest/no-standalone-expect": "error",
          "vitest/no-unneeded-async-expect-function": "error",
          "vitest/prefer-called-exactly-once-with": "error",
          "vitest/require-local-test-context-for-concurrent-snapshots": "error",
          "vitest/valid-describe-callback": "error",
          // expect(value, message) 的第二个参数是失败时显示的说明。
          "vitest/valid-expect": ["error", { maxArgs: 2 }],
          "vitest/valid-expect-in-promise": "error",
          "vitest/valid-title": "error",
          // 不在 recommended 中。vi.mock() 与 vi.doMock() 的模块写成 import('…')，路径与工厂返回的导出的类型由类型检查
          // 核对。写成字符串时，路径写错，模拟不生效，用例用的是真实的模块；导出的类型与原模块不符也不报错。
          "vitest/prefer-import-in-mock": "error",
        },
      },
      {
        // 请求测试经 test/helpers/test-app.ts 的夹具组装应用。用例自己组装的应用不连接本文件的测试库，用例之前不清理数据，
        // 日志也不写进 logCapture，见 README 的「测试」。
        files: ["test/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              paths: [
                {
                  name: "@nestjs/testing",
                  message:
                    "test/ 中只有 test/helpers/ 能组装应用，用例用 test/helpers/test-app.ts 的夹具",
                },
              ],
            },
          ],
        },
      },
      {
        // 夹具在这里组装应用。
        files: ["test/helpers/**"],
        rules: { "no-restricted-imports": "off" },
      },
      {
        // 请求测试从 test/helpers/test-app.ts 导入扩展后的 test，Vitest 插件不能跨模块追踪，认不出其中的测试调用：用例中的
        // expect 被误报为独立断言，所以关掉这条。依赖识别测试调用的规则（聚焦、禁用、重复的用例标题、无断言、条件断言）
        // 在这些文件中查不出问题，见 README 的「测试」。
        files: ["test/**/*.test.ts"],
        plugins: ["vitest"],
        rules: { "vitest/no-standalone-expect": "off" },
      },
      {
        // Vitest 的非对称匹配器（如 expect.any()、expect.objectContaining()）返回 any，用作对象属性值时触发这条规则。
        files: ["**/*.test.ts"],
        rules: { "typescript/no-unsafe-assignment": "off" },
      },
    ],
    options: {
      typeAware: true,
      typeCheck: true,
      // 有警告时检查也失败：vp check 默认遇到警告照样以 0 退出，报警告的规则拦不住任何改动。
      denyWarnings: true,
    },
  },
  test: {
    expect: { requireAssertions: true },
    allowOnly: false,
    // 只显示失败用例的 console 输出。请求测试中应用的日志经 LogCapture 写到 console，用例通过时不显示。
    silent: "passed-only",
    // 与 main.ts 一样先设置 zod 的中文消息。
    setupFiles: ["src/core/validation/zod-locale.ts"],
    projects: [
      // src/ 中的单元测试，不需要 Docker。
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      // test/ 中启动应用或连接数据库的测试。全局准备用 testcontainers 启动 PostgreSQL，只运行 unit 时不启动。
      {
        test: {
          name: "integration",
          include: ["test/**/*.test.ts"],
          globalSetup: ["test/helpers/global-setup.ts"],
        },
      },
    ],
  },
  pack: {
    // 应用与命令两个入口，构建为 dist/main.mjs 与 dist/cli.mjs。
    entry: ["src/main.ts", "src/cli.ts"],
    sourcemap: true,
    // dependencies 与 peerDependencies 中的包保持外部引用，运行时从 node_modules 加载。其余来自 node_modules 的包默认
    // 打进产物，只输出一条提示；设为空列表后，打包时报错并列出导入它的文件：生产代码导入的包要声明在 dependencies 中。
    deps: { onlyBundle: [] },
  },
});
