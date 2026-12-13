# AGENTS.md

给 AI 编程代理的规则。开始前先读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 命令与依赖

- 只用 pnpm，查包信息用 `pnpm view`。改了代码或模板，根目录的 `pnpm check` 与 `pnpm test` 都要通过。
- 两套模板是独立的工作区，在各自目录中安装和运行命令。
- 根 `package.json` 只声明 `vite-plus`；升级依赖时三个工作区一起改，要查的项见 CONTRIBUTING.md 的「依赖更新」。
- 直接依赖写精确版本，选版本前用 `pnpm view <包> dist-tags` 看全部标签。
- 升级 vite-plus 时，按模板 README 的「升级」一节同步 `catalog.vite` 与 `catalog.tsrs`。

## 模板

- 工具产生的文件加进模板的 `.gitignore`，否则会打进发布包。
- 不给模板加 CI、git hook 或 AGENTS.md；生成器不安装依赖、不初始化 git。
  - git hook 由 `vp config` 安装。项目生成在已有仓库的子目录中时，它把外层仓库的 `core.hooksPath` 指向子项目的 hook 目录，外层仓库原有的 hook 不再运行；外层仓库提交时，hook 在外层仓库的根目录运行 `vp staged`，找不到配置而失败。
- 不写入 Vite+ 的 AGENTS.md 标记块，运行 `vp create`、`vp migrate` 时加 `--no-agent`。
- 模板只写约定与原因，不写上游问题的链接与状态：生成的项目不会随上游修复更新。上游问题记在 `docs/UPSTREAM-ISSUES.md`，收录标准与格式见该文件。

## 设计与文档

- 模板是下游应用的起点，用户会在上面构建多模块、大量表与测试的应用：方案按这样的应用评估，在正确性、一致性与长期维护成本上取最佳，改动小、离现状近不是选择的理由。下游必然出现的需求（如用例间的数据隔离、替换外部服务）可以在模板中加示例承载，做法要有真实运行的示例或测试验证。
- 先查上游的做法，不自创结构：生成器参考 create-vue、create-vite，工具链参考 vite、Vite+，模板参考 NestJS 官方的 typescript-starter、文档与所用库的文档；上游源码克隆到 `.repo-research/`。写法尽量与上游一致，只在偏离非常有价值时才不同，并在模板 README 写明理由；少写几行代码、少一个依赖不算。
- 文档、注释与界面用中文；README 只写介绍与用法，不写进度。
- 决定改变后，同步修改所有提到它的文档。
- 给代理的规则只写在本文件，不另加 CLAUDE.md 等代理专用的文件：Claude Code 也读取 AGENTS.md。

## 测试与验证

- 加一项检查之前，先说清它拦住哪些别处拦不住的错误、代价是什么；拦不住新错误的检查不加。
- 新加的检查，先亲眼看到它对违规的情况报错。
- 用变异验证测试时，每种要拦的实现单独变异一次。先确认变异确实改变了行为，模板代码的变异还要先通过 `pnpm check`，再看测试是否失败。
- 测试、注释与文档中写到的依赖行为，按已安装版本的源码核对。说上游「推荐」某种做法，要能引出它文档中的原话。

## 提交与拉取请求

- 在分支上提交，不用 `--no-verify`；标题与描述按 CONTRIBUTING.md 的「提交信息」写。
- 描述与提交信息中不写 `owner/repo#编号`。
- 只在用户要求时合并，用 CONTRIBUTING.md 中的合并命令。
