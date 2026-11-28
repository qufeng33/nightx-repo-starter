import { defineConfig } from "vite-plus";

// 在工作区内任何目录运行 vp check，都用这里的 fmt 与 lint 配置，packages/create 中的同名配置不起作用。
export default defineConfig({
  // 格式化覆盖整个仓库，包括两套模板。模板的 fmt 配置也是默认值；某套模板改了 fmt 配置时，在这里用 overrides 给它同样的设置。
  fmt: {},
  lint: {
    // 两套模板是独立的工作区，类型检查要用它们各自的依赖，由端到端测试在生成的项目中运行。
    ignorePatterns: ["templates/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  staged: {
    "*": "vp check --fix",
  },
});
