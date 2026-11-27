# NestJS 项目

由 `@nightx/create` 的 nest 模板生成：单包项目，工具链统一使用 Vite+。目前包含工具链配置，还没有 NestJS 应用代码。

## 环境要求

需要 pnpm 12 或更高版本。`package.json` 的 `devEngines` 固定 pnpm 与 Node.js 的版本：

- `devEngines.packageManager`：运行的 pnpm 版本与声明不符时，pnpm 下载并改用声明的版本。更早的 pnpm 不能可靠地切换：pnpm 10 及更早的版本不会切换，而是用自身版本安装；pnpm 11 的部分版本切换时会改写锁文件，或装出无法运行的 pnpm 12。
- `devEngines.runtime`：`pnpm install` 下载声明版本的 Node.js，并在锁文件中记录确切版本和各平台安装包的校验值。经 pnpm 运行的脚本都使用这份 Node.js。终端里直接执行的 `node` 是用 pnpm 全局安装的 Node.js 时，pnpm 的全局命令按 `devEngines.runtime` 同样切换到这个版本（由 pnpm 的 `globalShims` 设置控制，默认开启）；mise、系统包管理器等其他方式安装的 `node` 不受影响。

`vp`（Vite+）是项目本地依赖，不需要全局安装。

不要在 pnpm 的全局配置中设置 `runtimeOnFail`。它优先于 `devEngines.runtime.onFail`：设为 `error` 或 `ignore` 时，pnpm 不再下载 Node.js，改用本机已有的版本：普通安装会删除锁文件中的 Node.js 记录，锁文件因此在不同机器之间来回改动；冻结安装（CI 中默认如此）则因锁文件与配置不符而失败。

## 快速开始

```bash
pnpm install # 安装依赖；首次安装时下载声明版本的 Node.js
pnpm check   # 格式、lint 与类型检查
```

## 目录结构

```
package.json            脚本；devEngines 固定 pnpm 与 Node.js 的版本
pnpm-workspace.yaml     Vite+ 工具链版本（catalog）与依赖覆盖
tsconfig.json           TypeScript 编译选项
vite.config.ts          格式化、lint 与类型检查配置
```

项目使用 ESM（`"type": "module"`）。

## 工具链约定

### Vite+ 依赖与配置

- Vite+ 内置 Vite、Rolldown、tsdown、Vitest、Oxlint、Oxfmt、tsrs 与 oxc-node，这些组件随 `vite-plus` 整体升级。不要单独安装 `vite`、`vitest`、`oxlint`、`oxfmt` 或 `typescript`。
- `vite-plus` 与 `tsrs` 在 `devDependencies` 中写作 `"catalog:"`，版本由 `pnpm-workspace.yaml` 的 `catalog` 提供。
- 代码从 `vite-plus`、`vite-plus/test` 导入，不直接从 `vite`、`vitest` 导入。`vite.config.ts` 中的 `vite-plus/prefer-vite-plus-imports` 规则会报错拦截。
- `pnpm-workspace.yaml` 的 `vite@*` 覆盖把所有 `vite` 依赖（包括插件声明的 peer 依赖）解析到 Vite+ 内核 `@voidzero-dev/vite-plus-core`，只保留一份 Vite。去掉它，插件会另装一份上游 Vite，与 `vp` 加载的不是同一个模块实例，跨副本的 `instanceof` 判断会失效。
- 引入带非可选 `vitest` peer 依赖的包（如 `@vitest/coverage-v8`）或使用浏览器测试模式时，在 `devDependencies` 中声明 `vitest`，并在 `pnpm-workspace.yaml` 的 `overrides` 中加 `vitest@*`，固定为 Vite+ 内置的版本。
- 不开启 `pack.exports`：它会在构建时改写 `package.json`。

### TypeScript

- 类型检查由 Vite+ 内置的 tsrs（TypeScript 7.1 的 Rust 移植）完成，`vp check` 在 lint 的同时报告类型错误。
- 另装与 Vite+ 内置版本相同的 `tsrs`，供编辑器语言服务使用，路径为 `node_modules/tsrs/tsdk`。
- 不安装 `typescript` 包：类型检查与编辑器语言服务都由 tsrs 提供。不使用 Nest CLI。
- `verbatimModuleSyntax` 已开启：只作类型使用的导入必须写成 `import type`。
- `skipLibCheck` 保持为 `true`，原因见[已知上游问题](#已知上游问题)。
- 不使用 TypeScript 7 已移除的选项，如 `baseUrl`、`moduleResolution: node10`。

## 升级

每次升级后运行两次 `pnpm install`，确认第二次不再改动 `pnpm-lock.yaml`，再运行 `pnpm check`。

- **Node.js：** 运行 `pnpm runtime set node latest`，它会把 `devEngines.runtime` 改为 Node.js 最新的稳定版本，并更新锁文件。
- **pnpm：** 运行 `pnpm self-update`，它会把 `devEngines.packageManager` 改为新版本。
- **Vite+：** 先运行 `pnpm view vite-plus@<版本> dependencies --json`，查出该版本依赖的 `vite`、`tsrs`、`vitest`。然后在 `pnpm-workspace.yaml` 中同时修改：
  - `catalog.vite-plus`：改为目标版本；
  - `catalog.vite`：改为输出中 `vite` 的值，即 `npm:@voidzero-dev/vite-plus-core@<内核版本>`；
  - `catalog.tsrs`：改为输出中 `tsrs` 的版本，去掉前缀 `=`，让编辑器与 `vp check` 使用同一个 tsrs；
  - 如果声明了 `vitest`：`overrides` 中的 `vitest@*` 改为输出中 `vitest` 的版本。

  安装后用 `pnpm exec vp toolchain` 核对。`vite-plus` 与 `vite` 别名的版本不匹配时，Vite+ 会在运行 Vite 命令前停止，并提示运行 `vp migrate`。

## 已知上游问题

下列问题影响本项目当前的配置。升级相关依赖时逐条复查；问题修复后删除对应条目，并撤销它要求的规避措施。状态核对于 2026-11-27。

### tsrs 偶发段错误或误报 TS2307

- **跟踪：** [oxc-project/tsrs#1114](https://github.com/oxc-project/tsrs/issues/1114)（OPEN，单个报告，尚未确认）。
- **影响：** 报告称同一个未改动的项目上，tsrs 随机段错误，或对存在的文件报告 TS2307。
- **处置：** 类型检查失败时先在本地复现。无法复现的段错误或 TS2307 记录现场，补充到该 issue。
- **复查：** issue 关闭，或 vite-plus 升级内置的 tsrs。

### 关闭 `skipLibCheck` 时 Drizzle 的声明文件报错

- **跟踪：** [drizzle-team/drizzle-orm#6728](https://github.com/drizzle-team/drizzle-orm/issues/6728)（OPEN）。
- **影响：** `skipLibCheck: false` 时，导入 Drizzle 1.0.0-rc.6 的 `drizzle-orm/pg-core` 即因声明文件缺少类型而无法通过类型检查。
- **处置：** `tsconfig.json` 开启 `skipLibCheck`，不要关闭它。
- **复查：** issue 关闭，或 Drizzle 发布新版本。

### 安装时提示 `yuku-core`、`yuku-parser` 已弃用

- **影响：** Vite+ 内核 `@voidzero-dev/vite-plus-core` 8.3.8001 依赖这两个包。它们因上游合并为 `yuku` 包而标记弃用，`pnpm install` 因此打印 `2 deprecated subdependencies found`。弃用说明称现有安装可以继续使用，但不再修复。
- **处置：** 无需处理，不覆盖它们的版本。
- **复查：** 升级 vite-plus 时。
