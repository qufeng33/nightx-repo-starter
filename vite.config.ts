import { defineConfig } from "vite-plus";

// 在工作区内任何目录运行 vp check，都用这里的 fmt 与 lint 配置，packages/create 中的同名配置不起作用。
export default defineConfig({
  // 格式化覆盖整个仓库，两套模板中的文件也按这里的配置格式化：某套模板改了 fmt 配置时，在这里给它同样的设置，选项用
  // overrides，不格式化的文件写进 ignorePatterns。
  fmt: {
    sortImports: true,
    // 同 templates/nest/vite.config.ts：drizzle-kit 生成的迁移与快照原样提交。
    ignorePatterns: ["templates/nest/drizzle/"],
  },
  lint: {
    // 两套模板是独立的工作区，类型检查要用它们各自的依赖，由端到端测试在生成的项目中运行。
    ignorePatterns: ["templates/**"],
    // 写了 plugins 就替换默认的插件，所以列上默认的 unicorn、typescript、oxc，再加 import。
    plugins: ["unicorn", "typescript", "oxc", "import"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    // 正确性类的规则默认只报警告，设为错误，与下面逐条开启的规则同级。
    categories: { correctness: "error" },
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // Vitest 按夹具函数第一个参数的解构判断它依赖哪些夹具，没有依赖时按 Vitest 文档写空解构 `{}`。
      "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }],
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
      "typescript/no-extraneous-class": "error",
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
        // 端到端测试直接从 vite-plus/test 导入 test，夹具在同一文件内扩展，Vitest 插件能追踪其中的测试调用。
        files: ["packages/create/test/**/*.test.ts"],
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
          // Vitest 的非对称匹配器（如 expect.any()、expect.objectContaining()）返回 any，用作对象属性值时触发这条规则。
          "typescript/no-unsafe-assignment": "off",
        },
      },
    ],
    options: {
      typeAware: true,
      typeCheck: true,
      // 有警告时检查也失败：vp check 默认遇到警告照样以 0 退出，报警告的规则拦不住任何改动。
      denyWarnings: true,
    },
  },
  staged: {
    "*": "vp check --fix",
  },
});
