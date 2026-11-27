# Monorepo 项目

由 `@nightx/create` 的 monorepo 模板生成：pnpm 工作区加 Turborepo，工具链统一使用 Vite+。目前包含仓库骨架与工具链配置，`apps/` 下还没有应用。

## 环境要求

需要 pnpm 12 或更高版本。根 `package.json` 的 `devEngines` 固定 pnpm 与 Node.js 的版本：

- `devEngines.packageManager`：运行的 pnpm 版本与声明不符时，pnpm 下载并改用声明的版本。更早的 pnpm 不能可靠地切换：pnpm 10 及更早的版本不会切换，而是用自身版本安装；pnpm 11 的部分版本切换时会改写锁文件，或装出无法运行的 pnpm 12。
- `devEngines.runtime`：`pnpm install` 下载声明版本的 Node.js，并在锁文件中记录确切版本和各平台安装包的校验值。经 pnpm 运行的脚本和 turbo 调度的任务都使用这份 Node.js。终端里直接执行的 `node` 是用 pnpm 全局安装的 Node.js 时，pnpm 的全局命令按 `devEngines.runtime` 同样切换到这个版本（由 pnpm 的 `globalShims` 设置控制，默认开启）；mise、系统包管理器等其他方式安装的 `node` 不受影响。

`vp`（Vite+）与 `turbo` 是项目本地依赖，不需要全局安装。

不要在 pnpm 的全局配置中设置 `runtimeOnFail`。它优先于 `devEngines.runtime.onFail`：设为 `error` 或 `ignore` 时，pnpm 不再下载 Node.js，改用本机已有的版本：普通安装会删除锁文件中的 Node.js 记录，锁文件因此在不同机器之间来回改动；冻结安装（CI 中默认如此）则因锁文件与配置不符而失败。

## 快速开始

```bash
pnpm install # 安装依赖；首次安装时下载声明版本的 Node.js
pnpm build   # 构建所有包
pnpm check   # 全仓的格式、lint 与类型检查
pnpm test    # 各包的单元测试
pnpm dev     # 启动各包的常驻开发任务
```

`build`、`test`、`dev` 是 `turbo run <任务>`，按包间依赖排序执行；`build` 与 `test` 缓存结果，常驻的 `dev` 不缓存。`check` 在根目录运行一次 `vp check`，原因见[Turborepo 与 Vite+ 的分工](#turborepo-与-vite-的分工)。

## 目录结构

```
apps/                   应用
packages/
  typescript-config/    共享 tsconfig（@repo/typescript-config）
package.json            根脚本；devEngines 固定 pnpm 与 Node.js 的版本
pnpm-workspace.yaml     工作区范围、Vite+ 工具链版本（catalog）与依赖覆盖
turbo.json              任务定义与缓存规则
vite.config.ts          全仓共用的格式化、lint 与类型检查配置
```

- 包名使用 `@repo/` 前缀。
- 所有包使用 ESM（`"type": "module"`）。

## 工具链约定

### Turborepo 与 Vite+ 的分工

- Turborepo 负责任务拓扑、过滤、缓存和常驻开发任务。
- 包内 `package.json` 的 scripts 只调用 Vite+ 的单项命令：`vp dev`、`vp build`、`vp pack`、`vp test`、`vpx --watch`。NestJS 应用同样如此，不使用 Nest CLI。
- 格式、lint 与类型检查不经 turbo，由根目录的 `pnpm check` 运行一次 `vp check`，覆盖所有包和根目录文件；包内不写 `check` 脚本。`vp check` 只检查运行时所在的目录，按包运行会漏掉根目录文件。代价是检查前不会先构建：被其他包引用的包，要能直接从源码完成类型检查。
- 不使用 `vp run`；包内脚本也不调用 `turbo run`。否则两套任务编排会相互嵌套。
- turbo 计算任务哈希时，默认只取包目录内未被 git 忽略的文件，加上根 `package.json`、锁文件等全局输入。根目录新增的文件只影响部分任务时，在 `turbo.json` 中把它加入这些任务的 `inputs`，并保留默认输入，例如 `"inputs": ["$TURBO_DEFAULT$", "$TURBO_ROOT$/<路径>"]`：只写根目录路径会替换默认输入，包内源码改动后任务仍命中旧缓存。影响所有任务的根目录文件加入 `globalDependencies`。

### Vite+ 依赖与配置

- Vite+ 内置 Vite、Rolldown、tsdown、Vitest、Oxlint、Oxfmt、tsrs 与 oxc-node，这些组件随 `vite-plus` 整体升级。不要单独安装 `vite`、`vitest`、`oxlint`、`oxfmt` 或 `typescript`。
- 使用 Vite+ 的包在 `devDependencies` 中写 `"vite-plus": "catalog:"`，版本统一由 `pnpm-workspace.yaml` 的 `catalog` 提供。
- 代码从 `vite-plus`、`vite-plus/test` 导入，不直接从 `vite`、`vitest` 导入。根配置的 `vite-plus/prefer-vite-plus-imports` 规则会报错拦截。
- `pnpm-workspace.yaml` 的 `vite@*` 覆盖把所有 `vite` 依赖（包括插件声明的 peer 依赖）解析到 Vite+ 内核 `@voidzero-dev/vite-plus-core`，全仓只保留一份 Vite。去掉它，插件会另装一份上游 Vite，与 `vp` 加载的不是同一个模块实例，跨副本的 `instanceof` 判断会失效。
- 引入带非可选 `vitest` peer 依赖的包（如 `@vitest/coverage-v8`）或使用浏览器测试模式时，在该包声明 `vitest`，并在 `pnpm-workspace.yaml` 的 `overrides` 中加 `vitest@*`，固定为 Vite+ 内置的版本。
- lint、格式化与类型检查只在根 `vite.config.ts` 中配置。包级差异写进根配置的 `lint.overrides` 或 `fmt.overrides`。
- 包内的 `vite.config.ts` 只放该包的 dev、build、test、pack 与框架插件配置。
- 不开启 `pack.exports`：它会在构建时改写 `package.json`。

### TypeScript

- 类型检查由 Vite+ 内置的 tsrs（TypeScript 7.1 的 Rust 移植）完成，`vp check` 在 lint 的同时报告类型错误。
- 根目录另装与 Vite+ 内置版本相同的 `tsrs`，供编辑器语言服务使用，路径为 `node_modules/tsrs/tsdk`。
- 不安装 `typescript` 包，原因见[已知上游问题](#已知上游问题)。
- 各包的 `tsconfig.json` 继承 `@repo/typescript-config/base.json`，并在 `devDependencies` 中写 `"@repo/typescript-config": "workspace:*"`。turbo 依据这条包间依赖，把共享配置计入各包的缓存哈希。
- `base.json` 只放与运行环境无关的严格选项。`module`、`moduleResolution`、`lib`、`types`、`jsx` 由各包按运行环境设置。
- `verbatimModuleSyntax` 已开启：只作类型使用的导入必须写成 `import type`。
- `skipLibCheck` 保持为 `true`，原因见[已知上游问题](#已知上游问题)。
- 用 `vp pack` 输出类型声明（`.d.mts`）的库，要在 `tsconfig.json` 中开启 `declaration` 与 `isolatedDeclarations`，并为所有导出写明类型。
- 不使用 TypeScript 7 已移除的选项，如 `baseUrl`、`moduleResolution: node10`。

## 升级

每次升级后运行两次 `pnpm install`，确认第二次不再改动 `pnpm-lock.yaml`，再运行 `pnpm build`、`pnpm check`、`pnpm test`。

- **Node.js：** 运行 `pnpm runtime set node latest`，它会把 `devEngines.runtime` 改为 Node.js 最新的稳定版本，并更新锁文件。
- **pnpm：** 运行 `pnpm self-update`，它会把 `devEngines.packageManager` 改为新版本。
- **Turborepo：** 运行 `pnpm add -D -w turbo@<版本>`。
- **Vite+：** 先运行 `pnpm view vite-plus@<版本> dependencies --json`，查出该版本依赖的 `vite`、`tsrs`、`vitest`。然后在 `pnpm-workspace.yaml` 中同时修改：
  - `catalog.vite-plus`：改为目标版本；
  - `catalog.vite`：改为输出中 `vite` 的值，即 `npm:@voidzero-dev/vite-plus-core@<内核版本>`；
  - `catalog.tsrs`：改为输出中 `tsrs` 的版本，去掉前缀 `=`，让编辑器与 `vp check` 使用同一个 tsrs；
  - 如果声明了 `vitest`：`overrides` 中的 `vitest@*` 改为输出中 `vitest` 的版本。

  安装后用 `pnpm exec vp toolchain` 核对。`vite-plus` 与 `vite` 别名的版本不匹配时，Vite+ 会在运行 Vite 命令前停止，并提示运行 `vp migrate`。

## 已知上游问题

下列问题影响本项目当前的配置。升级相关依赖时逐条复查；问题修复后删除对应条目，并撤销它要求的规避措施。状态核对于 2026-11-27。

### TypeScript 7.0 没有稳定的编译器 API

- **影响：** TypeScript 7.0 的 `typescript` 包根导出只有版本信息，编译器接口只以实验性的 `unstable/*` 子路径提供。Vite+ 内置的 tsdown 0.23.4 生成类型声明时，未开启 `isolatedDeclarations` 就要求安装 `typescript` 包，并提示尚不支持 7.0。
- **处置：** 不安装 `typescript` 包，类型检查由 tsrs 完成。需要输出类型声明的库开启 `isolatedDeclarations`，由 Oxc 生成声明。
- **复查：** TypeScript 7.1 正式发布时。

### tsrs 偶发段错误或误报 TS2307

- **跟踪：** [oxc-project/tsrs#1114](https://github.com/oxc-project/tsrs/issues/1114)（OPEN，单个报告，尚未确认）。
- **影响：** 报告称同一个未改动的项目上，tsrs 随机段错误，或对存在的文件报告 TS2307。
- **处置：** 类型检查失败时先在本地复现。无法复现的段错误或 TS2307 记录现场，补充到该 issue。
- **复查：** issue 关闭，或 vite-plus 升级内置的 tsrs。

### 关闭 `skipLibCheck` 时 Drizzle 的声明文件报错

- **跟踪：** [drizzle-team/drizzle-orm#6728](https://github.com/drizzle-team/drizzle-orm/issues/6728)（OPEN）。
- **影响：** `skipLibCheck: false` 时，导入 Drizzle 1.0.0-rc.6 的 `drizzle-orm/pg-core` 即因声明文件缺少类型而无法通过类型检查。
- **处置：** `@repo/typescript-config/base.json` 开启 `skipLibCheck`，各包不要关闭它。
- **复查：** issue 关闭，或 Drizzle 发布新版本。

### 安装时提示 `yuku-core`、`yuku-parser` 已弃用

- **影响：** Vite+ 内核 `@voidzero-dev/vite-plus-core` 8.3.8001 依赖这两个包。它们因上游合并为 `yuku` 包而标记弃用，`pnpm install` 因此打印 `2 deprecated subdependencies found`。弃用说明称现有安装可以继续使用，但不再修复。
- **处置：** 无需处理，不覆盖它们的版本。
- **复查：** 升级 vite-plus 时。
