# 参与开发

本文说明仓库的结构、开发命令与检查，以及改动如何进入 main、提交信息怎么写。生成器的用法见 [README](README.md)。

## 仓库结构

```
package.json            根工作区：devEngines、vite-plus 与转到成员执行的脚本
pnpm-workspace.yaml     工作区成员、catalog 与 overrides
vite.config.ts          整个仓库的格式化、lint 与提交前检查的配置
.gitattributes          所有文本文件以 LF 换行检出与提交
.vite-hooks/            git hook
.github/workflows/      CI 与拉取请求标题检查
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
- **CI：** 推送到 main 和拉取请求时，在 Ubuntu 与 macOS 上于仓库根目录运行 `pnpm check` 与 `pnpm test`，并用 zizmor 检查工作流的安全问题，「CI 通过」任务汇总这些任务的结果。模板目录本身不单独检查，模板的 `pnpm check` 等命令由端到端测试在生成的项目中运行。拉取请求另有「拉取请求标题」工作流检查标题格式。两者都是合并进 main 的必需检查，见[分支与拉取请求](#分支与拉取请求)。
- **版本一致性：** 仓库根目录与两套模板是三个独立的工作区。同一个依赖在它们的任何 `package.json` 依赖字段中出现时，实际版本必须相同；`pnpm-workspace.yaml` 的 `overrides` 中，同一个选择器的实际版本也必须相同。`catalog:` 按所在工作区的 catalog 解析成实际版本后比较。三个工作区根目录的 `devEngines` 也必须相同。升级依赖、Node.js 或 pnpm 时，三处一起改，然后运行 `pnpm check`。
- **端到端测试：** 先运行 `pnpm pack`，再在系统临时目录中用压缩包生成项目。monorepo 经 `npm exec` 生成，nest 经 `pnpm dlx` 生成，分别对应 `npm create` 与 `pnpm create` 的实际入口；与这两个命令一样不给命令名，由包管理器按 `bin` 字段找到命令。两者的缓存都放在测试目录中。生成后检查文件与模板逐一相同（`package.json` 只有 `name` 不同）、没有 `.git`，再运行 `pnpm install --frozen-lockfile` 与项目自己的命令，并临时放入一个有类型错误的文件，确认 `pnpm check` 报告它；最后用 git 确认新产生的文件都被 `.gitignore` 排除。其余用例直接运行解包后的入口，覆盖生成到已有目录（包括指向目录的符号链接）、包名转换，参数、pnpm 或目标目录不满足要求时的退出码、标准错误中的原因与文件状态，提问时输入结束的取消，以及写入失败后的回滚（用改坏了模板的包副本触发）。另检查压缩包附带被打包依赖的许可证。
- **手动验证：** 构建产物自带模板，`pnpm build` 后在临时目录中运行 `node <本仓库>/packages/create/dist/create.mjs` 即可，不必打包。提问界面只测试了输入结束时的取消，逐项回答的流程没有自动化测试，改动提问流程后在终端中手动运行一遍。Node.js 版本检查也没有自动化测试，可以用 `pnx node@24 packages/create/dist/create.mjs` 确认它在旧版本上报错退出。
- **打包：** 发布包只含 `dist`，`prepack` 会先构建。运行时依赖（`@clack/prompts`、`std-env`、`validate-npm-package-name` 及其依赖）全部打进构建产物，发布的包没有运行时依赖。`packages/create/vite.config.ts` 的 `pack.deps.onlyBundle` 列出允许打进产物的依赖，构建时出现名单以外的依赖会报错。构建同时生成 `dist/THIRD-PARTY-LICENSES.md`，收录被打包依赖的许可证原文；有依赖缺少许可证文件时构建失败。`packages/create/LICENSE` 随包发布：npm 与 pnpm 打包时总会带上包目录中的 `LICENSE`。
- **发布：** `publishConfig` 把发布地址固定为 npm 官方仓库（`https://registry.npmjs.org/`），并按公开包发布。它优先于用户配置的 `registry`，后者可能指向公司镜像；作用域包不声明 `access` 时按私有包发布。

## 分支与拉取请求

main 是唯一的长期分支，其中每个提交都通过了 CI，随时可以发布。

1. 从最新的 main 新建分支，在分支上提交。提交时 git hook 会检查并修正暂存的文件，见[生成器](#生成器)一节的「提交前检查」。
2. 推送分支，向 main 提交拉取请求。一个拉取请求只做一件事，不相关的改动分开提交。
3. 合并前必须满足下列条件，不要求审批：
   - 「CI 通过」检查成功。它汇总 CI 工作流中的其他任务，其中任何一个没有成功，它就失败。
   - 「拉取请求标题」检查成功。它按下面[标题](#标题)一节的规范检查拉取请求标题，改标题后自动重新检查。
   - 分支包含 main 的最新提交。落后时在拉取请求页面点「更新分支」，或者在本地运行 `git fetch origin && git merge origin/main` 后推送。这样产生的合并提交在压缩合并时一起消失。
4. 用压缩合并（squash merge）合并，这是仓库唯一允许的合并方式。在仓库目录中运行：

   ```bash
   gh pr view <编号> --json body --jq .body | gh pr merge <编号> --squash --delete-branch --body-file -
   ```

   这条命令把拉取请求的描述原样传为提交正文。不传正文时，GitHub 按仓库设置生成默认正文，生成时把超过 72 个字符的行在空格处断开，中文句子会从中间折行；网页上的合并按钮预填的也是这段折过行的正文，在网页上合并时要先在输入框中删掉这些折行。

不能直接推送 main，也不能强制推送或删除它。

## 提交信息

压缩合并把拉取请求压成 main 上的一个提交：

- 提交标题是拉取请求的标题，GitHub 在末尾加上 ` (#编号)`；
- 提交正文是拉取请求的描述。

所以拉取请求的标题和描述按下面的规范写。分支上各个提交的信息不进入 main，不作要求。

### 标题

标题遵循[约定式提交（Conventional Commits）1.0](https://www.conventionalcommits.org/zh-hans/v1.0.0/)，并限定了类型与范围：

```
<类型>(<范围>)!: <描述>
```

类型只能是下列之一：

| 类型       | 用于                               |
| ---------- | ---------------------------------- |
| `feat`     | 新增功能                           |
| `fix`      | 修复缺陷                           |
| `refactor` | 不改变行为的重构                   |
| `perf`     | 性能改进                           |
| `deps`     | 升级依赖                           |
| `docs`     | 只改文档                           |
| `chore`    | 其他：测试、CI、构建配置与仓库维护 |

- 范围可以省略。改动集中在一个包或一套模板时，写它的目录名：`create`、`monorepo` 或 `nest`。
- `!` 标记破坏性变更，即使用者必须改变用法才能继续使用的变更，比如删除或改名命令行选项、改变生成项目的结构。不是破坏性变更时不写。
- 冒号后空一格再写描述。描述用中文，概括合并后产生的结果，不单独使用「优化」「调整」「完善」这类无法核实的词。
- 标题前不加表情。

还原以前的提交时，标题写成 `revert: ` 加上被还原提交的标题，去掉末尾的编号。GitHub 的「还原」按钮生成的标题是 `Revert "…"`，要改成这种格式。

例子：

```
feat(create): 项目目录已存在时询问是否清空
fix(nest): 修正构建产物的入口路径
deps: 升级 vite-plus 到 1.8.0
feat(create)!: 去掉 --overwrite 选项，非空目录一律报错
revert: feat(create): 项目目录已存在时询问是否清空
```

### 正文

正文可以为空。需要说明多个事实时，每条以 `- ` 开头，写成能从改动本身核实的陈述。评审过程与验证记录写在拉取请求的评论中，不写进描述。

## 合并之后

- GitHub 自动删除远端分支。
- 压缩合并在 main 上产生新的提交，本地分支不是它的祖先，`git branch -d` 会拒绝删除。上面的合并命令带 `--delete-branch`，会删除本地分支；当前在该分支上时，先切换到 main 并快进到最新提交。用 `-R` 指定仓库运行时，gh 不处理本地分支，这时用 `git branch -D` 删除。
- 不在本地 main 上提交，更新时用 `git pull --ff-only`。

## 仓库设置

下列规则配置在 GitHub 的仓库设置中，不在代码里。修改设置时同步修改本节。

- **合并方式**（Settings → General → Pull Requests）：只允许压缩合并；压缩提交的标题取拉取请求标题，正文取拉取请求描述；合并后自动删除分支。
- **规则集 `main`**（Settings → Rules → Rulesets），作用于默认分支：
  - 要求经过拉取请求合并，审批人数为 0；
  - 要求「CI 通过」与「拉取请求标题」两个检查成功，检查结果必须来自 GitHub Actions，并且分支包含 main 的最新提交；
  - 禁止强制推送；
  - 禁止删除。
- **绕过名单：** 仓库管理员只能在合并拉取请求时绕过上述规则，例如 CI 本身出故障时合并修复；不能直接推送 main。

必需检查按任务名称匹配。改动「CI 通过」或「拉取请求标题」任务的 `name` 时，同步修改规则集，否则拉取请求会一直等待这个检查。
