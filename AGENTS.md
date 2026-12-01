# AGENTS.md

给 AI 编程代理的规则。开始前先读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 命令与依赖

- 只用 pnpm，查包信息用 `pnpm view`。改了代码或模板，根目录的 `pnpm check` 与 `pnpm test` 都要通过。
- 两套模板是独立的工作区，在各自目录中安装和运行命令。
- 根 `package.json` 只声明 `vite-plus`；升级依赖时三个工作区一起改。
- 直接依赖写精确版本，选版本前用 `pnpm view <包> dist-tags` 看全部标签。
- 升级 vite-plus 时，包括 Renovate 开的拉取请求，在同一分支上按模板 README 的「升级」一节同步 `catalog.vite` 与 `catalog.tsrs`。

## 模板

- 工具产生的文件加进模板的 `.gitignore`，否则会打进发布包。
- 不给模板加 CI、git hook 或 AGENTS.md；生成器不安装依赖、不初始化 git。
- 不写入 Vite+ 的 AGENTS.md 标记块，运行 `vp create`、`vp migrate` 时加 `--no-agent`。
- 模板只写约定与原因，不写上游问题的链接与状态：生成的项目不会随上游修复更新。上游问题记在 `docs/upstream-issues.md`，收录标准与格式见该文件。

## 设计与文档

- 先查上游的做法，不自创结构：生成器参考 create-vue、create-vite，工具链参考 vite、Vite+，模板参考 NestJS 官方的 typescript-starter、文档与所用库的文档；上游源码克隆到 `.repo-research/`。写法尽量与上游一致，只在偏离非常有价值时才不同，并在模板 README 写明理由；少写几行代码、少一个依赖不算。
- 新加的检查，先亲眼看到它对违规的情况报错。
- 文档、注释与界面用中文；README 只写介绍与用法，不写进度。
- 决定改变后，同步修改所有提到它的文档。

## 提交与拉取请求

- 在分支上提交，不用 `--no-verify`；标题与描述按 CONTRIBUTING.md 的「提交信息」写。
- 描述与提交信息中不写 `owner/repo#编号`。
- 只在用户要求时合并，用 CONTRIBUTING.md 中的合并命令。
