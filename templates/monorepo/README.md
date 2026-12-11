# Monorepo 项目

由 `@nightx/create` 的 monorepo 模板生成：pnpm 工作区加 Turborepo，工具链统一使用 Vite+。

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
pnpm-workspace.yaml     工作区范围、Vite+ 工具链版本（catalog）、依赖覆盖与 skill 的设置
tsconfig.json           根目录文件的类型检查配置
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
- 格式化时按 Oxfmt 的默认分组排序导入：Node.js 内置模块、依赖、`#` 开头的子路径导入、相对路径，组间空一行。只有副作用的导入不参与排序，在导入语句中的位置不变。`vp check` 报告顺序不对的导入，`vp check --fix` 重新排序。
- lint 有警告时检查也失败（`lint.options.denyWarnings`）：`vp check` 默认遇到警告照样以 0 退出。oxlint 的正确性类规则默认只报警告，设为错误，与逐条开启的规则同级。另外开启 ESLint 与 import 插件的 recommended、typescript-eslint 的 `strict-type-checked` 与 `stylistic-type-checked` 中不属于正确性类的规则；不开 oxlint 中属于 nursery 类的规则，它们不受语义化版本约束。与预设不同的选项及原因写在根 `vite.config.ts` 的注释中。个别调用处的例外不关闭整条规则，在该行之前写 `// oxlint-disable-next-line <规则> -- <原因>`。
- 测试文件不查 `typescript/no-unsafe-assignment`：Vitest 的非对称匹配器（如 `expect.any()`、`expect.objectContaining()`）返回 `any`，用作对象属性值时触发这条规则。
- 包内的 `vite.config.ts` 只放该包的 dev、build、test、pack 与框架插件配置。
- 不开启 `pack.exports`：它会在构建时改写 `package.json`。

### pnpm 设置

- `trustPolicy: no-downgrade`：依赖某个版本的可信度证据弱于比它早发布的正式版时（如以前的版本带来源证明，这个版本没有），pnpm 拒绝安装它，理由写在 `pnpm-workspace.yaml` 的注释中。范围依赖改选范围内其他的版本；没有别的版本可选时（如精确依赖）安装失败，报 `High-risk trust downgrade`，查明是维护者正常发布的版本后，在 `trustPolicyExclude` 中按版本放行。
- `skills.dirs: []` 不链接依赖附带的 AI 代理 skill：skill 的内容会成为 AI 编程代理的指令，批准一次就对该包以后的所有版本生效。需要时删掉这一项或列出要链接到的目录，再用 `pnpm approve` 批准要用的包。

### 测试

- 测试文件命名为 `*.test.ts` 或 `*.test.tsx`，放在所属包中；包脚本写 `vp test`，根目录的 `pnpm test` 经 turbo 运行各包的测试。
- 包加测试时，在该包 `vite.config.ts` 的 `test` 中设置 `expect: { requireAssertions: true }` 与 `allowOnly: false`：没有执行任何 `expect` 的用例失败，`node:assert` 的断言不计入；`.only` 在本地与 CI 都报错。
- 夹具用 `vite-plus/test` 中 `test.extend()` 的构建器写法，类型由夹具的返回值推断。文件或工作进程共享的资源设 `scope: "file"` 或 `scope: "worker"`，在 `onCleanup()` 中释放；多个资源拆成多个夹具，Vitest 按依赖的逆序清理。文件与工作进程作用域的夹具只能在模块顶层用 `test.override()` 覆盖，不能在 `describe` 中覆盖。
- 用例中的 spy 用 `using` 声明（`using spy = vi.spyOn(...)`），离开所在的块时自动还原；夹具中创建的 spy 在 `onCleanup()` 中还原。不开 Vitest 的 `restoreMocks`：它在每个用例之前还原全部 spy，文件或工作进程作用域夹具中的 spy 从第二个用例起就失效。
- 根 `vite.config.ts` 对 `**/*.test.{ts,tsx}` 开启 oxlint 的 Vitest 插件。插件能识别直接从 `vite-plus/test` 导入的 `test`，以及同一文件内 `extend()` 得到的 `test`。测试从本地模块导入扩展后的 `test` 时，插件不能跨模块追踪，认不出其中的测试调用：用例中的 `expect` 会被误报为 `no-standalone-expect`，聚焦、禁用、重复的用例标题、无断言与条件断言也查不出。在根 `vite.config.ts` 中给这些文件另加一个覆盖项，关掉 `vitest/no-standalone-expect`；这个覆盖项也要写 `plugins: ["vitest"]`，否则其中的 Vitest 规则不起作用。不依赖识别测试调用的规则在这些文件中照常生效，`.only` 与无断言由上面两项运行时检查拦住。

### TypeScript

- 类型检查由 Vite+ 内置的 tsrs（TypeScript 7.1 的 Rust 移植）完成，`vp check` 在 lint 的同时报告类型错误。
- 根目录另装与 Vite+ 内置版本相同的 `tsrs`，供编辑器语言服务使用，路径为 `node_modules/tsrs/tsdk`。
- 不安装 `typescript` 包：类型检查与编辑器语言服务都由 tsrs 提供。
- 各包的 `tsconfig.json` 继承 `@repo/typescript-config/base.json`，并在 `devDependencies` 中写 `"@repo/typescript-config": "workspace:*"`。turbo 依据这条包间依赖，把共享配置计入各包的缓存哈希。
- `base.json` 只放与运行环境无关的严格选项。`module`、`moduleResolution`、`lib`、`types`、`jsx` 由各包按运行环境设置。
- 根目录的 `tsconfig.json` 检查不属于任何包的文件，如根目录的 `vite.config.ts`。`vp check` 按离文件最近的 `tsconfig.json` 检查，这些文件没有它时按 TypeScript 的默认选项检查，`noUncheckedIndexedAccess` 等严格选项不生效。
  - 以相对路径继承 `base.json`。根目录的文件在 Node.js 中运行：`module` 设为 `nodenext`；同 Vite+ 的 monorepo 模板开启 `allowImportingTsExtensions`，导入本地文件写 `.ts` 后缀。
  - `exclude` 排除 `apps`、`packages`，Vite+ 的模板不排除。不排除时根配置也收录各包的文件，而包的选项与根目录不同（如 Nest 应用关闭 `erasableSyntaxOnly`），在根目录直接运行 `tsrs` 时按根目录的选项检查它们而报错。`pnpm-workspace.yaml` 加了工作区目录时，同步加进 `exclude`。
- `verbatimModuleSyntax` 已开启：只作类型使用的导入必须写成 `import type`。
- `exactOptionalPropertyTypes` 已开启，`tsc --init` 生成的配置也开启它：可选属性 `name?: string` 可以不写，但不能显式写成 `undefined`。按 `{ ...默认值, ...选项 }` 合并时，值为 `undefined` 的属性照样覆盖默认值；开启后，给 `name?: string` 传 `undefined` 在传入处就报类型错误。值可能是 `undefined` 时，有值才写这个属性，如 `...(name === undefined ? {} : { name })`；属性本来就要接受 `undefined` 时，声明为 `name?: string | undefined`。
- `erasableSyntaxOnly` 已开启：不能写枚举、带运行时代码的命名空间与构造函数参数属性这类需要转换才能运行的 TypeScript 语法，源码去掉类型标注就是可运行的 JavaScript。NestJS 应用按 Nest 文档在构造函数参数上写 `private readonly` 注入依赖，在该应用的 `tsconfig.json` 中设为 `false`。
- `skipLibCheck` 保持为 `true`，与 NestJS 官方的 typescript-starter 相同：不检查依赖自带的声明文件，依赖声明中的类型错误不会挡住本项目的类型检查。
- 用 `vp pack` 输出类型声明（`.d.mts`）的库，要在 `tsconfig.json` 中开启 `declaration` 与 `isolatedDeclarations`，并为所有导出写明类型：没有 `typescript` 包，声明由 Oxc 逐个文件生成。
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
