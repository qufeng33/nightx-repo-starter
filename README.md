# @nightx/create

生成 nightx 项目的脚手架，用一条命令创建项目：

```bash
pnpm create @nightx my-app
npm create @nightx@latest my-app
```

## 模板

- `monorepo`：pnpm 工作区加 Turborepo，工具链统一使用 Vite+；
- `nest`：单包的 NestJS 项目，用 Drizzle ORM 连接 PostgreSQL，工具链与 monorepo 相同。

生成的项目是模板的副本，各自的用法见 [`templates/monorepo/README.md`](templates/monorepo/README.md) 与 [`templates/nest/README.md`](templates/nest/README.md)，这两份 README 也会随项目一起生成。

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

生成器不安装依赖，也不初始化 git 仓库。前 4 步有任何一项不满足、或在提问时按 Ctrl+C、Ctrl+D 取消，生成器退出且不改动任何文件。出错或取消时原因写到标准错误，退出码为 1；成功时为 0。

## 参与开发

仓库结构、开发命令与检查，以及分支、拉取请求和提交信息的规范，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 作者

nightx <qufeng33@hotmail.com>

## 许可证

生成器以 MIT 许可证发布，见 [`LICENSE`](LICENSE)。模板文件及由它们生成的文件以 CC0 1.0 发布，生成的项目不必保留生成器的版权声明，见 [`packages/create/LICENSE`](packages/create/LICENSE)。
