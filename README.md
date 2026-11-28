# @nightx/create

生成 nightx 项目的脚手架，用一条命令创建项目：

```bash
pnpm create @nightx my-app
npm create @nightx@latest my-app
```

提供两套模板，目前都只有工具链骨架：

- `monorepo`：pnpm 工作区加 Turborepo，工具链统一使用 Vite+；
- `nest`：单包的 NestJS 项目，工具链与 monorepo 相同。

生成器尚未发布到 npm。

## 环境要求

- Node.js 26 或更高版本。版本不够时生成器直接退出。
- pnpm 12 或更高版本。生成的项目用 `devEngines` 固定 pnpm 与 Node.js 的版本，更早的 pnpm 不能可靠地切换到声明的版本，原因见各模板的 README。
- Linux 或 macOS。生成器与测试没有在 Windows 上验证。

## 用法

```bash
pnpm create @nightx                                             # 逐项提问
pnpm create @nightx my-app --no-interactive --template nest     # 不提问，用于脚本、CI 与 AI 代理
npm create @nightx@latest my-app -- --template nest             # npm create 要在选项前加 --
```

全部选项见 `npm create @nightx@latest -- --help`。

标准输入与输出都是终端时，生成器逐项询问命令中没有给出的项目目录和模板；不提问时缺少其中任何一项直接报错。空白的项目目录参数视为没有给出。提问时标准输入结束，按取消处理。在 AI 代理（由 std-env 识别）的终端中提问时，生成器先给出一条不经提问的完整命令。

生成器依次执行：

1. 检查 pnpm 不低于 12。
2. 确定项目目录：路径上最近的已有条目必须是目录或指向目录的符号链接，失效的符号链接报错；项目目录不能包含当前目录。项目目录不存在、为空或只有 `.git` 时直接使用；其中有其他文件时，在终端中确认是否删除它们（默认「否」），不提问时需要加 `--overwrite`。
3. 确定包名：默认取目录名，按 validate-npm-package-name 的新包规则校验。目录名不能用作包名时，在终端中询问包名并给出转换后的建议；不提问时直接使用转换结果，转换后仍不能用作包名就报错。
4. 确定模板。
5. 需要时删除项目目录中除 `.git` 以外的文件，复制模板，把 `package.json` 的 `name` 设为包名。复制失败时删除本次写入的文件；清空时删除的原有文件无法恢复。
6. 列出下一步的命令：进入项目目录、`pnpm install`。项目目录及其上级目录都不是 git 仓库时，再给出可选的 `git init && git add -A && git commit -m "初始化项目"`。

生成器不安装依赖，也不初始化 git 仓库。前 4 步有任何一项不满足、或在提问时按 Ctrl+C 取消，生成器退出且不改动任何文件。出错或取消时原因写到标准错误，退出码为 1；成功时为 0。

## 仓库结构

```
package.json            根工作区：devEngines、vite-plus 与转到成员执行的脚本
pnpm-workspace.yaml     工作区成员、catalog 与 overrides
vite.config.ts          整个仓库的格式化、lint 与提交前检查的配置
.vite-hooks/            git hook
CONTRIBUTING.md         分支、拉取请求与提交信息的规范
.github/workflows/      CI
packages/create/        生成器 @nightx/create
  src/                  命令入口
  scripts/              版本一致性检查
  test/                 端到端测试
templates/
  monorepo/             monorepo 模板
  nest/                 nest 模板
```

仓库根目录是一个 pnpm 工作区，成员只有 `packages/create`，锁文件在根目录。两套模板不是它的成员：每套模板都是独立的工作区，有自己的 `package.json`、`pnpm-workspace.yaml` 和锁文件，生成的项目原样使用它们，所以在模板目录中单独安装和运行命令。

根 `package.json` 只声明一个依赖 `vite-plus`，供格式化、lint 与 git hook 使用。生成器的其他依赖装在 `packages/create/node_modules`，不在模板查找依赖的上级目录中；每套模板也都声明了 `vite-plus`，模板向上查找依赖时不会多找到任何包。给根目录加模板没有声明的依赖会破坏这一点：模板漏写的依赖会被根目录的同名包补上，在模板目录中检查时发现不了，要到端到端测试在生成的项目中运行时才失败。

## 开发

改动经拉取请求压缩合并进 main，流程与提交信息的规范见 [CONTRIBUTING.md](CONTRIBUTING.md)。

### 模板

每套模板都是一个完整、可以直接运行的项目，生成出来的项目就是它的副本。在模板目录中安装依赖并运行它自己的命令（见该模板的 README）：

```bash
cd templates/nest
pnpm install
pnpm check
```

生成器构建时把 git 列出的模板文件复制到 `packages/create/dist/templates`，即已跟踪的文件加上未被忽略的新文件。因此：

- 依赖、构建产物和本地环境变量文件由模板自己的 `.gitignore` 排除。模板新增会产生文件的工具时，把它的产物加进该模板的 `.gitignore`。
- 模板目录中未被忽略的文件，即使没有提交，也会被复制进构建产物、打进包里。
- npm 与 pnpm 打包时会丢弃 `.gitignore`，所以构建时把它改名为 `_gitignore`，生成器复制时再改回来。需要同样处理的其他点文件，加进 `packages/create/src/dotfiles.ts`。

### 生成器

在仓库根目录运行。`check` 先在根目录运行 `vp check`，再与其余命令一样转到 `packages/create` 执行：

```bash
pnpm install
pnpm check   # 格式、lint 与类型检查，以及版本一致性检查
pnpm test    # 端到端测试
pnpm build   # 构建 packages/create/dist/create.mjs，并把模板复制到 dist/templates
```

- **格式化与 lint：** 配置在根目录的 `vite.config.ts`。在根工作区内任何目录运行 `vp check` 都用这份配置，`packages/create` 的 `vite.config.ts` 不写 `fmt` 与 `lint`，写了也不起作用。格式化覆盖整个仓库，包括两套模板；lint 与类型检查跳过模板，模板目录中的 `vp check` 用模板自己的配置。
- **提交前检查：** `pnpm install` 时根目录的 `prepare` 脚本运行 `vp config`，把 git 的 `core.hooksPath` 指向 `.vite-hooks/_`。提交时 pre-commit hook 运行 `vp staged`，对暂存的文件执行 `vp check --fix`：格式问题自动修正后随提交一起写入，lint 或类型错误使提交失败。用 `git commit --no-verify` 或环境变量 `VP_GIT_HOOKS=0` 可以跳过，CI 照样检查。
- **CI：** 推送到 main 和拉取请求时，在 Ubuntu 与 macOS 上于仓库根目录运行 `pnpm check` 与 `pnpm test`，「CI 通过」任务汇总它们的结果。模板目录本身不单独检查，模板的 `pnpm check` 等命令由端到端测试在生成的项目中运行。拉取请求另有「拉取请求标题」工作流检查标题格式。两者都是合并进 main 的必需检查，见 CONTRIBUTING.md。
- **版本一致性：** 仓库根目录与两套模板是三个独立的工作区。同一个依赖在它们的任何 `package.json` 依赖字段中出现时，实际版本必须相同；`pnpm-workspace.yaml` 的 `overrides` 中，同一个选择器的实际版本也必须相同。`catalog:` 按所在工作区的 catalog 解析成实际版本后比较。三个工作区根目录的 `devEngines` 也必须相同。升级依赖、Node.js 或 pnpm 时，三处一起改，然后运行 `pnpm check`。
- **端到端测试：** 先运行 `pnpm pack`，再在系统临时目录中用压缩包生成项目。monorepo 经 `npm exec` 生成，nest 经 `pnpm dlx` 生成，分别对应 `npm create` 与 `pnpm create` 的实际入口；与这两个命令一样不给命令名，由包管理器按 `bin` 字段找到命令。两者的缓存都放在测试目录中。生成后检查文件与模板逐一相同（`package.json` 只有 `name` 不同）、没有 `.git`，再运行 `pnpm install --frozen-lockfile` 与项目自己的命令，并临时放入一个有类型错误的文件，确认 `pnpm check` 报告它；最后用 git 确认新产生的文件都被 `.gitignore` 排除。其余用例直接运行解包后的入口，覆盖生成到已有目录（包括指向目录的符号链接）、包名转换，参数、pnpm 或目标目录不满足要求时的退出码、标准错误中的原因与文件状态，提问时输入结束的取消，以及写入失败后的回滚（用改坏了模板的包副本触发）。另检查压缩包附带被打包依赖的许可证。
- **手动验证：** 构建产物自带模板，`pnpm build` 后在临时目录中运行 `node <本仓库>/packages/create/dist/create.mjs` 即可，不必打包。提问界面只测试了输入结束时的取消，逐项回答的流程没有自动化测试，改动提问流程后在终端中手动运行一遍。Node.js 版本检查也没有自动化测试，可以用 `pnx node@24 packages/create/dist/create.mjs` 确认它在旧版本上报错退出。
- **打包：** 发布包只含 `dist`，`prepack` 会先构建。运行时依赖（`@clack/prompts`、`std-env`、`validate-npm-package-name` 及其依赖）全部打进构建产物，发布的包没有运行时依赖。`vite.config.ts` 的 `pack.deps.onlyBundle` 列出允许打进产物的依赖，构建时出现名单以外的依赖会报错。构建同时生成 `dist/THIRD-PARTY-LICENSES.md`，收录被打包依赖的许可证原文；有依赖缺少许可证文件时构建失败。
- **发布：** `publishConfig` 把发布地址固定为 npm 官方仓库（`https://registry.npmjs.org/`），并按公开包发布。它优先于用户配置的 `registry`，后者可能指向公司镜像；作用域包不声明 `access` 时按私有包发布。

## 作者

nightx <qufeng33@hotmail.com>

## 许可证

MIT，见 [`packages/create/LICENSE`](packages/create/LICENSE)。npm 与 pnpm 打包时总会带上包目录中的 `LICENSE`。
