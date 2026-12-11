#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import * as p from "@clack/prompts";
import { detectAgent } from "std-env";
import validatePackageName from "validate-npm-package-name";

import packageJson from "../package.json" with { type: "json" };
import { PACKED_DOTFILES } from "./dotfiles.ts";

const MIN_NODE_MAJOR = 26;
// 生成的项目用 devEngines.packageManager 固定 pnpm 版本。pnpm 10 及更早的版本不按它切换；
// pnpm 11 的部分版本切换时会改写锁文件，或装出无法运行的 pnpm 12。
const MIN_PNPM_MAJOR = 12;

const TEMPLATES = [
  { name: "monorepo", hint: "pnpm 工作区 + Turborepo" },
  { name: "nest", hint: "单包 NestJS 项目" },
] as const;
type TemplateName = (typeof TEMPLATES)[number]["name"];
const TEMPLATE_NAMES = TEMPLATES.map((template) => template.name);

const DEFAULT_DIR = "my-app";
const YES_NO = { active: "是", inactive: "否" } as const;
const CANCELLED = "已取消，没有写入任何文件。";
const GIT_COMMAND = 'git init && git add -A && git commit -m "初始化项目"';
const PACKAGE_NAME_HINT =
  "包名请以小写字母或数字开头，只用小写字母、数字和「-」「.」「_」，不超过 214 个字符，且不要与 Node.js 内置模块、node_modules 或 favicon.ico 同名。";
const ORIGINAL_DOTFILES = new Map(
  [...PACKED_DOTFILES].map(([original, packed]) => [packed, original]),
);

const OPTIONS = {
  template: { type: "string", short: "t" },
  overwrite: { type: "boolean" },
  interactive: { type: "boolean" },
  version: { type: "boolean", short: "v" },
  help: { type: "boolean", short: "h" },
} as const;

const USAGE = `用法：create-nightx [项目目录] [选项]

选项：
  -t, --template <名称>  模板：${TEMPLATE_NAMES.join("、")}
      --overwrite        项目目录不为空时，删除其中除 .git 以外的文件后继续
      --interactive      逐项询问命令中缺少的参数（在终端中运行时默认开启）
      --no-interactive   不提问，缺少参数或需要确认时直接报错
  -v, --version          显示版本
  -h, --help             显示本帮助

通过 npm create 运行时，选项前要加 --，例如：
  npm create @nightx@latest my-app -- --template nest`;

const { version } = packageJson;

/** 预期内的失败。消息说明原因，直接显示给用户，不打印调用栈。 */
class CreateError extends Error {}

/** 项目目录的状态。 */
type Target =
  // 不存在；firstMissing 是路径上第一个不存在的目录，生成时从它开始新建，失败时删除它。
  | { kind: "missing"; firstMissing: string }
  | { kind: "directory"; entries: string[] }
  // 不能在这里生成项目，problem 说明原因。
  | { kind: "invalid"; problem: string };

// clack 的提问只在提交或取消时返回。标准输入结束，或在终端中按 Ctrl+D 关闭了 clack 内部的 readline 时，提问不会返回，
// 进程会带着未完成的顶层 await 以退出码 13 退出。交互时输入一结束就触发这个信号，Ctrl+D 另外注册为取消键，
// 两种情况下未完成的提问都按取消处理。
const inputEnded = new AbortController();

interface CliArgs {
  dir: string | undefined;
  template?: string;
  overwrite?: boolean;
  interactive?: boolean;
  version?: boolean;
  help?: boolean;
}

interface Options {
  targetDir: string;
  target: Exclude<Target, { kind: "invalid" }>;
  packageName: string;
  template: TemplateName;
  /** 目标目录不为空，且已同意删除其中除 .git 以外的文件。 */
  overwrite: boolean;
}

process.exitCode = await main();

async function main(): Promise<number> {
  // engines 字段与当前 Node.js 不符时，npm 只给出警告，仍会运行本命令。
  if (!(Number.parseInt(process.versions.node, 10) >= MIN_NODE_MAJOR)) {
    console.error(`需要 Node.js ${MIN_NODE_MAJOR} 或更高版本，当前是 ${process.versions.node}。`);
    return 1;
  }

  let args: CliArgs;
  try {
    args = parseCliArgs();
  } catch (error) {
    if (!(error instanceof CreateError)) {
      throw error;
    }
    console.error(`${error.message}\n\n${USAGE}`);
    return 1;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.version) {
    console.log(version);
    return 0;
  }

  const interactive = args.interactive ?? (process.stdin.isTTY && process.stdout.isTTY);
  if (interactive) {
    process.stdin.once("end", () => inputEnded.abort());
    p.updateSettings({ aliases: { "\x04": "cancel" } });
  }
  p.intro(`@nightx/create ${version}`);
  if (interactive && detectAgent().name !== undefined) {
    p.log.info(
      `在 AI 代理中可以不经提问、一次生成：\npnpm create @nightx <项目目录> --no-interactive --template <${TEMPLATE_NAMES.join("|")}>`,
    );
  }
  try {
    checkPnpm();
    const options = await resolveOptions(args, interactive);
    writeProject(options);
    printNextSteps(options);
    return 0;
  } catch (error) {
    if (!(error instanceof CreateError)) {
      throw error;
    }
    p.cancel(error.message, { output: process.stderr });
    return 1;
  }
}

function parseCliArgs(): CliArgs {
  // 严格模式的报错只有英文。关闭严格模式后逐个校验 tokens：拒绝未知选项、缺少值的字符串选项和带值的布尔选项，
  // 用中文指出出错的选项。
  const { values, positionals, tokens } = parseArgs({
    options: OPTIONS,
    allowPositionals: true,
    allowNegative: true,
    strict: false,
    tokens: true,
  });
  for (const token of tokens) {
    if (token.kind !== "option") {
      continue;
    }
    const type = Object.hasOwn(OPTIONS, token.name)
      ? OPTIONS[token.name as keyof typeof OPTIONS].type
      : undefined;
    if (type === undefined || (type === "string" && token.rawName.startsWith("--no-"))) {
      throw new CreateError(`无法识别的选项：${token.rawName}`);
    }
    if (type === "string" && token.value === undefined) {
      throw new CreateError(`选项 ${token.rawName} 需要一个值。`);
    }
    if (type === "boolean" && token.value !== undefined) {
      throw new CreateError(`选项 ${token.rawName} 不接受值。`);
    }
  }
  if (positionals.length > 1) {
    throw new CreateError(`只能指定一个项目目录，收到：${positionals.join(" ")}`);
  }
  return { dir: positionals[0], ...(values as Omit<CliArgs, "dir">) };
}

function checkPnpm(): void {
  // 在临时目录运行：当前目录如果属于另一个固定了 pnpm 版本的项目，pnpm 会先切换成那个版本。
  const result = spawnSync("pnpm", ["--version"], { cwd: os.tmpdir(), encoding: "utf8" });
  const pnpmVersion = result.status === 0 ? result.stdout.trim() : undefined;
  if (pnpmVersion === undefined) {
    throw new CreateError(
      `没有可用的 pnpm（pnpm --version 运行失败）。按 https://pnpm.io/installation 安装 pnpm ${MIN_PNPM_MAJOR} 或更高版本后重试。`,
    );
  }
  if (!(Number.parseInt(pnpmVersion, 10) >= MIN_PNPM_MAJOR)) {
    throw new CreateError(
      `当前 pnpm 是 ${pnpmVersion}，需要 ${MIN_PNPM_MAJOR} 或更高版本。按 https://pnpm.io/installation 升级后重试。`,
    );
  }
}

async function resolveOptions(args: CliArgs, interactive: boolean): Promise<Options> {
  // 空白的目录参数视为没有给出：path.resolve("") 是当前目录，加上 --overwrite 会清空它。
  const argDir = args.dir?.trim() || undefined;
  const argTemplate = templateFromArg(args.template);
  if (!interactive && argDir === undefined) {
    throw new CreateError("缺少项目目录。");
  }
  if (!interactive && argTemplate === undefined) {
    throw new CreateError(`缺少 --template，可选值：${TEMPLATE_NAMES.join("、")}。`);
  }

  const dir =
    argDir ??
    (answer(
      await p.text({
        message: "项目目录",
        placeholder: DEFAULT_DIR,
        defaultValue: DEFAULT_DIR,
        signal: inputEnded.signal,
        validate: (value) => {
          const target = inspectTarget(path.resolve(value?.trim() || DEFAULT_DIR));
          return target.kind === "invalid" ? target.problem : undefined;
        },
      }),
    ).trim() ||
      DEFAULT_DIR);
  const targetDir = path.resolve(dir);
  const target = inspectTarget(targetDir);
  if (target.kind === "invalid") {
    throw new CreateError(target.problem);
  }

  const overwrite = await resolveOverwrite(targetDir, target, args.overwrite, interactive);
  const packageName = await resolvePackageName(path.basename(targetDir), interactive);
  const template =
    argTemplate ??
    answer(
      await p.select<TemplateName>({
        // 交互库自带的操作提示只有英文，关掉后把中文说明写进问题。
        message: "选择模板（↑/↓ 选择，Enter 确认）",
        showInstructions: false,
        signal: inputEnded.signal,
        options: TEMPLATES.map(({ name, hint }) => ({ value: name, label: name, hint })),
      }),
    );
  return { targetDir, target, packageName, template, overwrite };
}

function answer<T>(value: T): Exclude<T, symbol> {
  if (p.isCancel(value)) {
    throw new CreateError(CANCELLED);
  }
  return value as Exclude<T, symbol>;
}

function templateFromArg(name: string | undefined): TemplateName | undefined {
  if (name === undefined || TEMPLATE_NAMES.some((template) => template === name)) {
    return name as TemplateName | undefined;
  }
  throw new CreateError(`没有名为「${name}」的模板，可选值：${TEMPLATE_NAMES.join("、")}。`);
}

/**
 * 检查能否在 targetDir 生成项目：路径上最近的已有条目必须是目录，已有的项目目录不能包含当前目录。
 * 读取路径失败时（如符号链接循环、没有权限）同样返回 invalid，problem 中带上系统给出的原因。
 */
function inspectTarget(targetDir: string): Target {
  try {
    // 不用 fs.existsSync：它跟随符号链接，会把失效的链接当成不存在，生成失败时这个链接会被当作新建的目录删除。
    let existing = targetDir;
    let firstMissing: string | undefined;
    while (!entryExists(existing)) {
      firstMissing = existing;
      existing = path.dirname(existing);
    }
    const stat = fs.statSync(existing, { throwIfNoEntry: false });
    const shown = `「${path.relative(process.cwd(), existing)}」`;
    if (stat === undefined) {
      return { kind: "invalid", problem: `${shown}是失效的符号链接，指向的位置不存在。` };
    }
    if (!stat.isDirectory()) {
      return { kind: "invalid", problem: `${shown}已存在，且不是目录。` };
    }
    if (firstMissing !== undefined) {
      return { kind: "missing", firstMissing };
    }
    // 包含当前目录的目录必然不为空，清空它会删掉当前目录。
    const relative = path.relative(fs.realpathSync(targetDir), process.cwd());
    if (relative !== "" && relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative)) {
      return {
        kind: "invalid",
        problem: `${describeDir(targetDir)}包含当前目录，不能在这里生成项目。`,
      };
    }
    return { kind: "directory", entries: fs.readdirSync(targetDir) };
  } catch (error) {
    return {
      kind: "invalid",
      problem: `无法读取${describeDir(targetDir)}：${errorMessage(error)}。`,
    };
  }
}

/**
 * 路径上有条目时返回 true。与 fs.existsSync 不同，失效的符号链接也算存在。
 * 只有 ENOENT 与 ENOTDIR（路径中的某一级不是目录）表示不存在，其他错误照常抛出。
 */
function entryExists(file: string): boolean {
  try {
    fs.lstatSync(file);
    return true;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return false;
    }
    throw error;
  }
}

/** 返回是否需要先清空项目目录；目录不为空且没有得到同意时抛出 CreateError。 */
async function resolveOverwrite(
  targetDir: string,
  target: Options["target"],
  flag: boolean | undefined,
  interactive: boolean,
): Promise<boolean> {
  // 目录不存在、为空或只有 .git 时，直接在其中生成。
  if (target.kind === "missing" || target.entries.every((entry) => entry === ".git")) {
    return false;
  }
  if (flag === true) {
    return true;
  }
  if (flag === undefined && interactive) {
    const confirmed = answer(
      await p.confirm({
        message: `${describeDir(targetDir)}不为空。删除其中除 .git 以外的文件后继续？`,
        initialValue: false,
        signal: inputEnded.signal,
        ...YES_NO,
      }),
    );
    if (!confirmed) {
      throw new CreateError(CANCELLED);
    }
    return true;
  }
  throw new CreateError(
    `${describeDir(targetDir)}不为空。加 --overwrite 删除其中除 .git 以外的文件后继续，或换一个目录。`,
  );
}

/** 包名默认取目录名；目录名不能用作包名时，交互环境中询问，非交互环境中自动转换。 */
async function resolvePackageName(dirName: string, interactive: boolean): Promise<string> {
  if (isValidPackageName(dirName)) {
    return dirName;
  }
  const suggestion = toValidPackageName(dirName);
  if (interactive) {
    return answer(
      await p.text({
        message: `目录名「${dirName}」不能用作包名，请输入包名`,
        placeholder: suggestion,
        defaultValue: suggestion,
        signal: inputEnded.signal,
        validate: (value) => packageNameProblem(value || suggestion),
      }),
    );
  }
  if (!isValidPackageName(suggestion)) {
    throw new CreateError(
      `目录名「${dirName}」不能用作包名，也无法自动转换。${PACKAGE_NAME_HINT}请换一个目录名。`,
    );
  }
  p.log.info(`目录名「${dirName}」不能用作包名，包名改用「${suggestion}」。`);
  return suggestion;
}

function isValidPackageName(name: string): boolean {
  return validatePackageName(name).validForNewPackages;
}

function packageNameProblem(name: string): string | undefined {
  if (name === "") {
    return "请输入包名。";
  }
  return isValidPackageName(name)
    ? undefined
    : `「${name}」不能用作包名。${PACKAGE_NAME_HINT}需要作用域时写成「@作用域/包名」。`;
}

/** 转换结果仍可能不能用作包名，例如为空或与 Node.js 内置模块同名。 */
function toValidPackageName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|-+$/g, "");
}

/**
 * 按需清空项目目录，复制模板并设置包名。
 *
 * 复制或设置包名失败时，删除本次写入的文件后抛出 CreateError；清空目录时删除的原有文件无法恢复。
 * 从检查项目目录到生成结束，假定没有其他程序改动项目目录。
 */
function writeProject({ targetDir, target, packageName, template, overwrite }: Options): void {
  if (overwrite) {
    try {
      removeAllExceptGit(targetDir);
    } catch (error) {
      throw new CreateError(
        `清空${describeDir(targetDir)}失败：${errorMessage(error)}。目录中可能留有部分原有文件，模板文件还没有写入。`,
        { cause: error },
      );
    }
  }

  const sourceDir = fileURLToPath(new URL(`templates/${template}/`, import.meta.url));
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    // 逐项复制进项目目录。项目目录可以是指向目录的符号链接，cpSync(sourceDir, targetDir) 会拒绝覆盖这个链接。
    for (const entry of fs.readdirSync(sourceDir)) {
      fs.cpSync(path.join(sourceDir, entry), path.join(targetDir, entry), { recursive: true });
    }
    for (const file of fs.readdirSync(sourceDir, { recursive: true, encoding: "utf8" })) {
      const original = ORIGINAL_DOTFILES.get(path.basename(file));
      if (original !== undefined) {
        const from = path.join(targetDir, file);
        fs.renameSync(from, path.join(path.dirname(from), original));
      }
    }
    const manifestPath = path.join(targetDir, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
    manifest.name = packageName;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  } catch (error) {
    const reason = errorMessage(error);
    try {
      // 写入前项目目录不存在，或其中只有 .git（不为空的目录已经清空）。
      if (target.kind === "missing") {
        fs.rmSync(target.firstMissing, { recursive: true, force: true });
      } else {
        removeAllExceptGit(targetDir);
      }
    } catch (cleanupError) {
      throw new CreateError(
        `生成项目失败：${reason}。清理本次写入的文件时也失败：${errorMessage(cleanupError)}。请手动检查 ${targetDir}。`,
        { cause: error },
      );
    }
    throw new CreateError(`生成项目失败：${reason}。已删除本次写入的文件。`, { cause: error });
  }
}

function removeAllExceptGit(dir: string): void {
  for (const entry of fs.readdirSync(dir)) {
    if (entry !== ".git") {
      fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
    }
  }
}

function printNextSteps({ targetDir, template }: Options): void {
  const relative = path.relative(process.cwd(), targetDir);
  p.log.success(`已在${describeDir(targetDir)}中用 ${template} 模板生成项目`);
  // 以 - 开头的路径会被 cd 当作选项，前面加上 ./。
  const cdTarget = relative.startsWith("-") ? `./${relative}` : relative;
  const steps = relative === "" ? [] : [`cd ${shellQuote(cdTarget)}`];
  steps.push("pnpm install");
  if (!isInGitRepo(targetDir)) {
    steps.push("", "# 可选：用 git 管理项目", GIT_COMMAND);
  }
  p.note(steps.join("\n"), "下一步");
  p.outro("可用的命令见项目的 README.md。");
}

/** 按 POSIX shell 的规则加引号，用户可以直接复制运行。 */
function shellQuote(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

/** 目录自身或任一上级目录含有 .git（工作树与子模块的 .git 是文件，同样算在内）。 */
function isInGitRepo(dir: string): boolean {
  for (let current = dir; ; current = path.dirname(current)) {
    if (fs.existsSync(path.join(current, ".git"))) {
      return true;
    }
    if (path.dirname(current) === current) {
      return false;
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 相对当前目录描述目录，用在提问与报错里。 */
function describeDir(dir: string): string {
  const relative = path.relative(process.cwd(), dir);
  return relative === "" ? "当前目录" : `目录「${relative}」`;
}
