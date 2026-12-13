# 参与开发

仓库结构、开发命令与协作流程。生成器的用法见 [README](README.md)，给 AI 编程代理的规则见 [AGENTS.md](AGENTS.md)。

## 仓库结构

```
package.json            根工作区：devEngines、vite-plus 与转到成员执行的脚本
pnpm-workspace.yaml     工作区成员、catalog 与 overrides
vite.config.ts          整个仓库的格式化、lint 与提交前检查的配置
tsconfig.json           共享的编译选项与根目录文件的类型检查配置
.gitattributes          所有文本文件以 LF 换行检出与提交
LICENSE                 MIT 许可证全文，GitHub 据此识别许可证，不要加入其他内容
AGENTS.md               给 AI 编程代理的规则
docs/UPSTREAM-ISSUES.md 模板依赖的上游缺陷与限制，升级依赖时复查；docs/ 的其他文件不提交
.vite-hooks/            git hook
.github/workflows/      CI 与拉取请求标题检查
packages/create/        生成器 @nightx/create
  src/                  命令入口
  scripts/              版本一致性检查
  test/                 端到端测试
  LICENSE               随包发布的许可证，另外写明模板文件以 CC0 1.0 发布
templates/
  monorepo/             monorepo 模板
  nest/                 nest 模板
```

根目录是 pnpm 工作区，成员只有 `packages/create`。两套模板各是独立的工作区，有自己的 `package.json`、`pnpm-workspace.yaml` 和锁文件，生成的项目原样使用它们。

根 `package.json` 只声明 `vite-plus`。不要给根目录加模板没有声明的依赖：模板漏写的依赖会被它补上，在模板目录中检查时发现不了。

## 开发

### 模板

每套模板都是可以直接运行的项目，在模板目录中安装和运行命令，见该模板的 README：

```bash
cd templates/nest
pnpm install
pnpm check
```

- 构建时，模板中未被 git 忽略的文件都会复制进发布包，没有提交的也一样。给模板加了会产生文件的工具，就把它的产物加进该模板的 `.gitignore`。
- 打包会丢弃 `.gitignore`，所以构建时把它改名为 `_gitignore`，生成项目时再改回来。其他要这样处理的点文件加进 `packages/create/src/dotfiles.ts`。

### 生成器

在仓库根目录运行：

```bash
pnpm install
pnpm check   # 格式、lint、类型检查与版本一致性检查
pnpm test    # 端到端测试，需要 Docker
pnpm build   # 构建 packages/create/dist，并把模板复制进去
```

- **格式化与 lint：** 只在根目录的 `vite.config.ts` 中配置，写在 `packages/create` 的配置里不起作用。格式化覆盖整个仓库，模板中的文件也按根配置格式化：模板改了 `fmt` 配置时，在根配置中给它同样的设置，如 nest 模板不格式化 `drizzle/`；三份配置都按 Oxfmt 的默认分组排序导入。lint 与类型检查跳过模板，模板用自己的配置。三份配置开启同一套 lint 规则：正确性类，加上 ESLint 与 import 插件的 recommended、typescript-eslint 的 `strict-type-checked` 与 `stylistic-type-checked`；改动规则时三份一起改，只服务于某套模板的选项除外。
- **类型检查：** `vp check` 按离文件最近的 `tsconfig.json` 检查。根目录的 `tsconfig.json` 写共享的编译选项，只收录根目录的 TS 文件（`include: ["*.ts"]`），如 `vite.config.ts`；没有它时这些文件按 TypeScript 的默认选项检查，`noUncheckedIndexedAccess` 等选项不生效。`packages/create` 继承它，另加 `types: ["node"]`：根工作区只装 `vite-plus`，没有 `@types/node`。根配置不像 vite-plus 仓库那样用 `exclude` 排除子目录：根目录下还有被 git 忽略的 `.repo-research/` 与各自独立的模板工作区，漏排除一个，根程序就会收进它们的文件。
- **提交前检查：** `pnpm install` 时安装 git hook。提交时对暂存的文件运行 `vp check --fix`，格式问题自动修正，lint 或类型错误使提交失败。
- **CI：** 在 Ubuntu 上运行 `pnpm check` 与 `pnpm test`，推送到 main 与手动运行时另在 macOS 上运行；用 zizmor 检查工作流的安全问题，「CI 通过」汇总这些任务的结果；拉取请求另检查标题。与 create-vue、vite 不同，拉取请求不在 macOS 上运行：GitHub 的 macOS 运行器有时分配不到，任务没开始就被取消，挡住合并；它没有 Docker，只跑一部分测试，见下面的「端到端测试」。macOS 上的问题在合并后的运行中暴露。
- **版本一致性：** 三个工作区中，同一个依赖、`overrides` 中同一个选择器与 `devEngines` 的版本必须相同；vite-plus 依赖的 `tsrs`、`vite` 等包，版本还要与已安装的 vite-plus 声明的相同。`pnpm check` 会检查这两项。升级时三处一起改。
- **依赖更新：** 手动升级。查出的新版本一起升级，放在一个拉取请求中，需要改模板代码来适配的升级单独开拉取请求；同一个依赖在三个工作区一起改。要查的有：
  - 直接依赖：用 `pnpm view <包> dist-tags` 看全部标签，`pnpm outdated` 只与 `latest` 比较。用预发布版的依赖看它所在那条线的标签，如 drizzle 看 `rc`。drizzle 还把分支上的构建发布成带提交哈希的预发布版本，如 `1.0.0-rc.5-ab785fc`，按 semver 排在 `1.0.0-rc.6` 之后，不是新版本。`tsrs` 与 `vite` 别名不单独升级，升级 vite-plus 时按模板 README 的「升级」一节同步 `catalog.vite` 与 `catalog.tsrs`。
  - `devEngines` 中的 pnpm 与 Node.js。
  - 工作流中的 Action：按提交哈希固定，行尾注释写版本。升级时用 `gh api repos/<所有者>/<仓库>/commits/<标签> --jq .sha` 查新版本标签指向的提交。
  - 锁文件中的间接依赖：只改直接依赖时它们不变。在三个工作区分别运行 `pnpm update -r`，直接依赖是精确版本，不受影响，间接依赖升级到版本范围内的新版本。

  升级后按 [docs/UPSTREAM-ISSUES.md](docs/UPSTREAM-ISSUES.md) 复查该依赖的一节。不用 Renovate：它默认一个依赖开一个拉取请求，逐个更新分支、等 CI、合并，维护的人少时这些开销超过它省下的工夫，读发布说明、借机改进模板仍要自己做；维护的人多了、同时开着的拉取请求多了，再考虑接入，按周把升级合成一个拉取请求。也不用 Dependabot：它不升级 `devEngines` 中的 pnpm 与 Node.js，`pnpm-workspace.yaml` 中只读取 catalog，不读取 `overrides`。

- **端到端测试：** 打包后在系统临时目录中分别经 `npm exec` 与 `pnpm dlx` 生成项目，确认文件与模板一致，再在其中安装依赖、运行项目自己的命令；其余用例覆盖参数、目录状态与写入失败后的回滚。nest 项目还要用 node 直接运行构建产物，进程只带用例给出的环境变量。先做不需要数据库的检查：
  - 配置无效时启动失败，报错是中文，日志仍是 JSON，`LOG_LEVEL` 与 `NEST_LOG_LEVEL` 都设成 `fatal` 也照样输出；
  - 标准输入不是终端时，计算密码哈希的命令说明原因后以退出码 1 结束；
  - 数据库连不上时，迁移命令（`dist/cli.mjs migrate`）与应用都以退出码 1 结束，错误写成 JSON 日志，应用不监听端口。

  再用 testcontainers 启动 PostgreSQL：
  - 应用在空库上启动，有尚未执行的迁移，以退出码 1 结束，不执行迁移；
  - 迁移命令在这个库上执行迁移，日志都写到标准错误；库中还没有管理员，不设 `ADMIN_PASSWORD_HASH` 时，重置管理员密码的命令创建应用失败，记下 fatal 日志后立即以退出码 1 结束，不等连接池的空闲时限，`LOG_LEVEL` 设为 `error` 时不输出 `log` 级别的日志；
  - 应用在这个库上启动，`/readyz` 的数据库检查通过；请求探针与 `/api` 下的路径，核对追踪 id 与请求日志；以 `.env.example` 中开发用的管理员登录，再用访问令牌读当前用户；运行重置管理员密码的命令，标准输出只有新密码，日志中没有新密码，以它登录后须先修改密码；
  - 在同一端口再启动一个实例，它记下 fatal 日志后以退出码 1 结束；
  - 发送 `SIGTERM` 后，关闭前的等待期间就绪探针返回 503、其他请求照常处理，进程最后以同一个信号退出，标准输出全程是 JSON。

  端到端测试与 nest 模板的请求测试都要用 Docker。没有 Docker 时（如 GitHub 的 macOS 运行器）设置 `E2E_NO_DOCKER=1`，nest 项目只跑单元测试（`pnpm test --project unit`），构建产物只做上面不需要数据库的检查；CI 的 macOS 任务这样设置，数据库相关的测试只在 Ubuntu 上运行。测试不在检测不到 Docker 时自动跳过，否则本地没装 Docker 也会显示全部通过。

- **手动验证：** 逐项回答的提问流程与 Node.js 版本检查没有自动化测试。改动后运行 `pnpm build`，再在临时目录中运行 `node <本仓库>/packages/create/dist/create.mjs`；旧版 Node.js 用 `pnx node@24 packages/create/dist/create.mjs` 检查。
- **打包：** 发布包只含 `dist`，运行时依赖全部打进产物。`packages/create/vite.config.ts` 的 `pack.deps.onlyBundle` 列出允许打进产物的依赖，名单以外的依赖使构建失败；被打包依赖的许可证写入 `dist/THIRD-PARTY-LICENSES.md`。
- **发布：** `publishConfig` 固定发布到 npm 官方仓库并按公开包发布，不受用户配置的镜像影响。

## 分支与拉取请求

1. 从最新的 main 新建分支，在分支上提交。
2. 推送分支，向 main 开拉取请求。一个拉取请求只做一件事。
3. 合并前，「CI 通过」与「拉取请求标题」两个检查必须成功，分支必须包含 main 的最新提交（落后时在拉取请求页面点「更新分支」）。不要求审批。改动可能在 macOS 上表现不同时（路径、子进程、文件权限等），先用 `gh workflow run ci.yml --ref <分支>` 对分支手动运行 CI。
4. 只能压缩合并。在仓库目录中运行：

   ```bash
   gh pr view <编号> --json body --jq .body | gh pr merge <编号> --squash --delete-branch --body-file -
   ```

   它把描述原样作为提交正文，删除远端与本地分支；当前在该分支上时，先切回 main 并快进到最新提交。GitHub 默认生成的正文会在 72 个字符处折行，在网页上合并时要先删掉这些折行。

main 不能直接推送、强制推送或删除。不在本地 main 上提交，更新时用 `git pull --ff-only`。

## 提交信息

压缩合并后，main 上的提交标题是拉取请求标题加 ` (#编号)`，正文是拉取请求描述。分支上各个提交的信息不进入 main，不作要求。

### 标题

遵循[约定式提交（Conventional Commits）1.0](https://www.conventionalcommits.org/zh-hans/v1.0.0/)，写成 `<类型>(<范围>)!: <描述>`。类型只能是下列之一：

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
- `!` 标记破坏性变更，即使用者必须改变用法的变更。
- 描述用中文，概括合并后的结果，不单独使用「优化」「调整」这类无法核实的词；标题前不加表情。
- 还原写成 `revert: ` 加原提交的标题，去掉末尾的编号。

例子：

```
feat(create): 项目目录已存在时询问是否清空
deps: 升级 vite-plus 到 1.8.0
feat(create)!: 去掉 --overwrite 选项，非空目录一律报错
revert: feat(create): 项目目录已存在时询问是否清空
```

### 正文

正文可以为空。说明多个事实时，每条以 `- ` 开头，写成能从改动本身核实的陈述。评审过程与验证记录写在拉取请求的评论中，不写进描述。
