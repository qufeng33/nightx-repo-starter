// 端到端测试：打包生成器，在系统临时目录中经 npm create 与 pnpm create 的实际入口（npm exec、pnpm dlx）运行压缩包，
// 与这两个命令一样不给命令名，由包管理器按包的 bin 字段找到命令。验证生成的文件与模板一致，再安装依赖并运行项目自己的
// 命令；nest 项目还要启动构建产物、发送请求。其余用例直接用 node 运行解包后的入口，验证参数、环境与目标目录各种情况下的
// 退出码、输出和目录的最终状态。
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { afterAll, beforeAll, describe, expect, onTestFinished, test, vi } from "vite-plus/test";

const packageDir = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(packageDir, "../..");
const GIT_HINT = 'git init && git add -A && git commit -m "初始化项目"';

let workDir = "";
let tarball = "";
let bin = "";

// 测试从 pnpm 脚本中启动，pnpm 在环境中加入了小写的 npm_*、pnpm_* 变量（如 npm_config_user_agent、
// pnpm_config_verify_deps_before_run），它们会改变子进程中 npm 与 pnpm 的行为。去掉它们，保留用户自己的 PNPM_HOME、
// NPM_CONFIG_* 等大写变量，让子进程按用户终端中的配置运行。同时隔离用户的 git 配置（模板目录、hook、默认分支等）。
const baseEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^p?npm_/.test(key))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

interface RunResult {
  status: number | null;
  stderr: string;
  /** 标准输出与标准错误合在一起，用于断言和失败时显示。 */
  output: string;
}

interface RunOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** spawnSync 阻塞期间测试框架的超时无法触发，由它终止卡住的子进程。 */
  timeout?: number;
}

function run(
  command: string,
  args: string[],
  { cwd, env, timeout = 60_000 }: RunOptions,
): RunResult {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...baseEnv, ...env },
    timeout,
  });
  const error = result.error ? `\n${result.error.message}` : "";
  return {
    status: result.status,
    stderr: result.stderr ?? "",
    output: `${result.stdout ?? ""}${result.stderr ?? ""}${error}`.trim(),
  };
}

/** 用 node 直接运行解包后的入口，不经包管理器安装，可以控制 PATH。 */
function create(args: string[], cwd: string, env?: NodeJS.ProcessEnv): RunResult {
  return run(process.execPath, [bin, ...args], { cwd, env });
}

/**
 * 预期内的失败：退出码为 1，原因写在标准错误中，没有调用栈。reason 是应有的原因，
 * 用来排除在别的检查中失败的情况，否则「文件没有改动」之类的断言照样成立。
 */
function expectFailure(result: RunResult, reason: string): void {
  expect(result.status, result.output).toBe(1);
  expect(result.stderr, result.output).toContain(reason);
  expect(result.output).not.toMatch(/^\s+at /m);
}

/** git ls-files 列出的文件。逐行输出时，git 给非 ASCII 的文件名加引号并转义，所以用 -z 按 NUL 分隔。 */
function gitFiles(cwd: string, options: string[]): string[] {
  return execFileSync("git", ["ls-files", "-z", ...options], {
    cwd,
    encoding: "utf8",
    env: baseEnv,
  })
    .split("\0")
    .filter(Boolean)
    .sort();
}

/** 模板在仓库中的文件，与构建时复制进 dist 的范围相同：git 已跟踪的文件，加上未被忽略的新文件。 */
function templateFiles(templateDir: string): string[] {
  return gitFiles(templateDir, ["--cached", "--others", "--exclude-standard"]).filter((file) =>
    fs.existsSync(path.join(templateDir, file)),
  );
}

/** 目录中除 .git 以外的所有文件。 */
function projectFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .filter((file) => file.split(path.sep)[0] !== ".git")
    .sort();
}

/** 模板文件在项目中逐一相同；根 package.json 只有 name 不同。 */
function expectSameAsTemplate(projectDir: string, template: string, packageName: string): void {
  const templateDir = path.join(repoRoot, "templates", template);
  for (const file of templateFiles(templateDir)) {
    const actual = fs.readFileSync(path.join(projectDir, file), "utf8");
    const expected = fs.readFileSync(path.join(templateDir, file), "utf8");
    if (file === "package.json") {
      expect(JSON.parse(actual), file).toEqual({ ...JSON.parse(expected), name: packageName });
    } else {
      expect(actual, file).toBe(expected);
    }
  }
}

/**
 * 按 package.json 中 start 脚本的参数直接用 node 运行构建产物。经 pnpm 运行时，SIGTERM 发给的是 pnpm，
 * 应用能否收到信号、以什么退出码结束都由 pnpm 决定。
 */
function startArgs(projectDir: string): string[] {
  const { scripts } = JSON.parse(
    fs.readFileSync(path.join(projectDir, "package.json"), "utf8"),
  ) as {
    scripts: { start: string };
  };
  const [command, ...args] = scripts.start.split(" ");
  expect(command).toBe("node");
  return args;
}

/** nest 项目构建之后：配置无效时启动失败；正常启动后响应探针请求、记录请求日志，收到 SIGTERM 后退出。 */
async function verifyNestApp(projectDir: string): Promise<void> {
  const args = startArgs(projectDir);

  const invalid = run(process.execPath, args, { cwd: projectDir, env: { PORT: "abc" } });
  expect(invalid.status, invalid.output).toBe(1);
  expect(invalid.stderr, invalid.output).toContain("PORT");

  // PORT=0 由系统分配端口，实际端口取自启动日志。
  const app = spawn(process.execPath, args, { cwd: projectDir, env: { ...baseEnv, PORT: "0" } });
  onTestFinished(() => {
    app.kill("SIGKILL");
  });
  let stdout = "";
  let stderr = "";
  app.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  app.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const exited = new Promise<NodeJS.Signals | null>((resolve) => {
    app.once("exit", (_code, signal) => resolve(signal));
  });
  // 日志是 pino 输出的 JSON，一行一条。
  const logs = () =>
    stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  const port = await vi.waitFor(
    () => {
      const started = logs().find((log) => String(log.msg).startsWith("已启动："));
      if (started === undefined) throw new Error(`应用没有启动：\n${stdout}${stderr}`);
      return new URL(String(started.msg).slice("已启动：".length)).port;
    },
    { timeout: 30_000, interval: 100 },
  );

  const livez = await fetch(`http://127.0.0.1:${port}/livez`);
  expect(livez.status).toBe(200);
  expect(livez.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/);
  await livez.body?.cancel();

  // 成功的探针请求不记录，用一个 404 请求检查请求日志。日志在响应结束后写出。
  const missing = await fetch(`http://127.0.0.1:${port}/missing`);
  expect(missing.status).toBe(404);
  await missing.body?.cancel();
  const traceId = missing.headers.get("x-trace-id");
  await vi.waitFor(() => {
    expect(logs().find((log) => log.traceId === traceId)).toMatchObject({
      req: { url: "/missing" },
      res: { statusCode: 404 },
    });
  });

  // 应用执行完关闭钩子后，以同一个信号结束进程。
  app.kill("SIGTERM");
  const signal = await Promise.race([
    exited,
    delay(10_000, undefined, { ref: false }).then(() => {
      throw new Error(`收到 SIGTERM 后 10 秒仍未退出：\n${stdout}${stderr}`);
    }),
  ]);
  expect(signal, `${stdout}${stderr}`).toBe("SIGTERM");
}

beforeAll(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "nightx-create-e2e-"));
  execFileSync("pnpm", ["pack", "--pack-destination", workDir], { cwd: packageDir, stdio: "pipe" });
  const name = fs.readdirSync(workDir).find((file) => file.endsWith(".tgz"));
  if (name === undefined) {
    throw new Error(`pnpm pack 没有在 ${workDir} 生成压缩包`);
  }
  tarball = path.join(workDir, name);
  execFileSync("tar", ["-xzf", tarball, "-C", workDir]);
  bin = path.join(workDir, "package/dist/create.mjs");
});

afterAll(() => {
  fs.rmSync(workDir, { recursive: true, force: true });
});

describe.each([
  { entry: "npm exec", template: "monorepo", commands: ["build", "check", "test"] },
  {
    entry: "pnpm dlx",
    template: "nest",
    commands: ["check", "test", "build"],
    verify: verifyNestApp,
  },
])("经 $entry 生成 $template 项目", ({ entry, template, commands, verify }) => {
  test("文件与模板一致，安装依赖后项目命令通过", async () => {
    const cwd = fs.mkdtempSync(path.join(workDir, `${template}-`));
    const args = ["my-app", "--template", template];
    // 两个入口的缓存都放进测试目录，不在用户的 npm、pnpm 缓存中留下条目。npm exec 把路径当作命令，压缩包要写成 file: 包名。
    const created =
      entry === "npm exec"
        ? run(
            "npm",
            ["exec", "--yes", `--cache=${workDir}/npm-cache`, `file:${tarball}`, "--", ...args],
            { cwd },
          )
        : run("pnpm", [`--cache-dir=${workDir}/pnpm-cache`, "dlx", tarball, ...args], { cwd });
    expect(created.status, created.output).toBe(0);
    expect(created.output).toContain(GIT_HINT);

    const projectDir = path.join(cwd, "my-app");
    const files = templateFiles(path.join(repoRoot, "templates", template));
    expect(projectFiles(projectDir)).toEqual(files);
    expectSameAsTemplate(projectDir, template, "my-app");
    expect(fs.existsSync(path.join(projectDir, ".git")), "生成器不初始化 git").toBe(false);

    // 锁文件与 package.json 不符时 --frozen-lockfile 失败，即模板测过的依赖版本必须原样可用。
    const install = run("pnpm", ["install", "--frozen-lockfile"], {
      cwd: projectDir,
      timeout: 300_000,
    });
    expect(install.status, install.output).toBe(0);
    for (const command of commands) {
      const result = run("pnpm", [command], { cwd: projectDir, timeout: 300_000 });
      expect(result.status, `pnpm ${command}\n${result.output}`).toBe(0);
    }
    await verify?.(projectDir);

    // 关掉类型检查时，没有类型错误的项目照样通过上面的 check。临时放入有类型错误的文件，确认 check 会报告它。
    const typeError = path.join(projectDir, "type-error.ts");
    fs.writeFileSync(typeError, "export const value: string = 42;\n");
    const check = run("pnpm", ["check"], { cwd: projectDir, timeout: 300_000 });
    expect(check.status, check.output).not.toBe(0);
    expect(check.output).toContain("TS2322");
    fs.rmSync(typeError);

    // 安装与项目命令不改动模板文件；新产生的依赖和构建产物都被改回原名的 .gitignore 排除。
    expectSameAsTemplate(projectDir, template, "my-app");
    expect(run("git", ["init"], { cwd: projectDir }).status).toBe(0);
    expect(gitFiles(projectDir, ["--others", "--exclude-standard"])).toEqual(files);
  });
});

describe("生成到已有目录", () => {
  test("加 --overwrite 时清空非空目录，保留 .git", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "overwrite-"));
    const target = path.join(cwd, "my-app");
    fs.mkdirSync(path.join(target, ".git"), { recursive: true });
    fs.writeFileSync(path.join(target, ".git", "HEAD"), "ref: refs/heads/main\n");
    fs.mkdirSync(path.join(target, "old"));
    fs.writeFileSync(path.join(target, "old", "file.txt"), "");
    fs.writeFileSync(path.join(target, "package.json"), "{}");

    const result = create(["my-app", "--template", "nest", "--overwrite"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(fs.readFileSync(path.join(target, ".git", "HEAD"), "utf8")).toBe(
      "ref: refs/heads/main\n",
    );
    expect(projectFiles(target)).toEqual(templateFiles(path.join(repoRoot, "templates", "nest")));
    expectSameAsTemplate(target, "nest", "my-app");
    // 目标目录已经是 git 仓库。
    expect(result.output).not.toContain(GIT_HINT);
  });

  test("只有 .git 的目录视为空目录，不需要 --overwrite", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "git-only-"));
    const target = path.join(cwd, "my-app");
    fs.mkdirSync(path.join(target, ".git"), { recursive: true });

    const result = create(["my-app", "--template", "nest"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(fs.existsSync(path.join(target, ".git"))).toBe(true);
    expect(fs.existsSync(path.join(target, "package.json"))).toBe(true);
  });

  test("位于已有 git 仓库内时不提示 git 初始化", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "inside-repo-"));
    expect(run("git", ["init"], { cwd }).status).toBe(0);

    const result = create(["my-app", "--template", "nest"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain(GIT_HINT);
  });

  test("项目目录是指向非空目录的符号链接时，加 --overwrite 生成到它指向的目录", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "symlink-"));
    const real = path.join(cwd, "real");
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, "old.txt"), "");
    fs.symlinkSync("real", path.join(cwd, "my-app"));

    const result = create(["my-app", "--template", "nest", "--overwrite"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(fs.lstatSync(path.join(cwd, "my-app")).isSymbolicLink()).toBe(true);
    expect(projectFiles(real)).toEqual(templateFiles(path.join(repoRoot, "templates", "nest")));
    expectSameAsTemplate(real, "nest", "my-app");
  });

  test("目录名不能用作包名时，非交互环境中自动转换包名", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "package-name-"));
    const result = create(["My App", "--template", "nest"], cwd);
    expect(result.status, result.output).toBe(0);
    expectSameAsTemplate(path.join(cwd, "My App"), "nest", "my-app");
    // 下一步里的 cd 命令可以直接复制运行。
    expect(result.output).toContain("cd 'My App'");
  });
});

describe("参数、环境或目标目录不满足要求时退出，不改动文件", () => {
  test.each([
    { name: "模板名无效", args: ["my-app", "--template", "unknown"], reason: "「unknown」" },
    { name: "非交互环境缺少 --template", args: ["my-app"], reason: "缺少 --template" },
    { name: "非交互环境缺少项目目录", args: ["--template", "nest"], reason: "缺少项目目录" },
    // 空字符串解析为当前目录，加上 --overwrite 会清空它。
    {
      name: "项目目录参数为空",
      args: ["", "--template", "nest", "--overwrite"],
      reason: "缺少项目目录",
    },
    {
      name: "选项无法识别",
      args: ["my-app", "--template", "nest", "--no-git"],
      reason: "--no-git",
    },
    { name: "选项缺少值", args: ["my-app", "--template"], reason: "--template 需要一个值" },
    {
      name: "布尔选项带值",
      args: ["my-app", "--template", "nest", "--overwrite=yes"],
      reason: "--overwrite 不接受值",
    },
    {
      name: "目录名转换后仍不能用作包名",
      args: ["node_modules", "--template", "nest"],
      reason: "「node_modules」",
    },
  ])("$name", ({ args, reason }) => {
    const cwd = fs.mkdtempSync(path.join(workDir, "args-"));
    expectFailure(create(args, cwd), reason);
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  test.each(["file", "file/my-app"])("目标路径 %s 经过已有的文件", (target) => {
    const cwd = fs.mkdtempSync(path.join(workDir, "file-"));
    fs.writeFileSync(path.join(cwd, "file"), "keep");
    expectFailure(create([target, "--template", "nest"], cwd), "「file」已存在");
    expect(fs.readdirSync(cwd)).toEqual(["file"]);
    expect(fs.readFileSync(path.join(cwd, "file"), "utf8")).toBe("keep");
  });

  test.each(["link", "link/my-app"])("目标路径 %s 经过失效的符号链接", (target) => {
    const cwd = fs.mkdtempSync(path.join(workDir, "dangling-"));
    fs.symlinkSync("missing", path.join(cwd, "link"));
    expectFailure(create([target, "--template", "nest"], cwd), "「link」是失效的符号链接");
    expect(fs.readdirSync(cwd)).toEqual(["link"]);
    expect(fs.readlinkSync(path.join(cwd, "link"))).toBe("missing");
  });

  test("目标目录不为空且没有 --overwrite", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "non-empty-"));
    fs.mkdirSync(path.join(cwd, "my-app"));
    fs.writeFileSync(path.join(cwd, "my-app", "keep.txt"), "");
    expectFailure(create(["my-app", "--template", "nest"], cwd), "不为空");
    expect(fs.readdirSync(path.join(cwd, "my-app"))).toEqual(["keep.txt"]);
  });

  test("目标目录包含当前目录，即使加了 --overwrite", () => {
    const outer = fs.mkdtempSync(path.join(workDir, "ancestor-"));
    const cwd = path.join(outer, "inner");
    fs.mkdirSync(cwd);
    expectFailure(create(["..", "--template", "nest", "--overwrite"], cwd), "包含当前目录");
    expect(fs.readdirSync(outer)).toEqual(["inner"]);
  });

  test.each([
    { name: "找不到 pnpm", scripts: {}, reason: "没有可用的 pnpm" },
    {
      name: "pnpm 低于 12",
      scripts: { pnpm: "#!/bin/sh\necho 11.28.6\n" },
      reason: "当前 pnpm 是 11.28.6",
    },
  ])("$name", ({ scripts, reason }) => {
    const cwd = fs.mkdtempSync(path.join(workDir, "pnpm-"));
    const pathDir = fs.mkdtempSync(path.join(workDir, "bin-"));
    for (const [name, content] of Object.entries(scripts)) {
      fs.writeFileSync(path.join(pathDir, name), content, { mode: 0o755 });
    }
    expectFailure(create(["my-app", "--template", "nest"], cwd, { PATH: pathDir }), reason);
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  // spawnSync 没有给子进程输入，子进程的标准输入一开始就结束了。
  test("提问时输入结束，按取消退出", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "input-ended-"));
    expectFailure(create(["--interactive"], cwd), "已取消");
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  test("确认是否清空时输入结束，不删除文件", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "input-ended-"));
    fs.mkdirSync(path.join(cwd, "my-app"));
    fs.writeFileSync(path.join(cwd, "my-app", "keep.txt"), "");
    expectFailure(create(["my-app", "--template", "nest", "--interactive"], cwd), "已取消");
    expect(fs.readdirSync(path.join(cwd, "my-app"))).toEqual(["keep.txt"]);
  });
});

describe("写入失败时删除本次写入的文件", () => {
  // 改坏包副本中 nest 模板的 package.json，生成在复制完模板之后失败。
  let brokenBin = "";
  beforeAll(() => {
    const brokenDir = path.join(workDir, "broken-package");
    fs.cpSync(path.join(workDir, "package"), brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, "dist", "templates", "nest", "package.json"), "{");
    brokenBin = path.join(brokenDir, "dist", "create.mjs");
  });

  function createBroken(args: string[], cwd: string): RunResult {
    return run(process.execPath, [brokenBin, ...args], { cwd });
  }

  test("项目目录及其上级目录是新建的", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "rollback-"));
    expectFailure(createBroken(["a/b/my-app", "--template", "nest"], cwd), "已删除本次写入的文件");
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  test("项目目录原本只有 .git", () => {
    const cwd = fs.mkdtempSync(path.join(workDir, "rollback-"));
    const target = path.join(cwd, "my-app");
    fs.mkdirSync(path.join(target, ".git"), { recursive: true });
    fs.writeFileSync(path.join(target, ".git", "HEAD"), "ref: refs/heads/main\n");
    expectFailure(createBroken(["my-app", "--template", "nest"], cwd), "已删除本次写入的文件");
    expect(fs.readdirSync(target)).toEqual([".git"]);
    expect(fs.readFileSync(path.join(target, ".git", "HEAD"), "utf8")).toBe(
      "ref: refs/heads/main\n",
    );
  });
});

test("压缩包附带生成器与被打包依赖的许可证", () => {
  // 包目录的 LICENSE 另外写明模板文件以 CC0 1.0 发布。包目录没有许可证文件时，
  // pnpm 打包时改放工作区根目录只含 MIT 的 LICENSE。
  expect(fs.readFileSync(path.join(workDir, "package", "LICENSE"), "utf8")).toBe(
    fs.readFileSync(path.join(packageDir, "LICENSE"), "utf8"),
  );
  const licenses = fs.readFileSync(
    path.join(workDir, "package", "dist", "THIRD-PARTY-LICENSES.md"),
    "utf8",
  );
  // 生成器直接导入的依赖。
  for (const name of ["@clack/prompts", "std-env", "validate-npm-package-name"]) {
    expect(licenses).toContain(name);
  }
});
