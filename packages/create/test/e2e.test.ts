// 端到端测试：打包生成器，在系统临时目录中经 npm create 与 pnpm create 的实际入口（npm exec、pnpm dlx）运行压缩包，
// 与这两个命令一样不给命令名，由包管理器按包的 bin 字段找到命令。验证生成的文件与模板一致，再安装依赖并运行项目自己的
// 命令；nest 项目还要连接 testcontainers 启动的 PostgreSQL，运行构建产物的命令与应用、发送请求。其余用例直接用 node
// 运行解包后的入口，验证参数、环境与目标目录各种情况下的退出码、输出和目录的最终状态。
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { getContainerRuntimeClient } from "testcontainers";
import { describe, expect, onTestFinished, test as baseTest, vi } from "vite-plus/test";

const packageDir = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(packageDir, "../..");
const GIT_HINT = 'git init && git add -A && git commit -m "初始化项目"';
/** nest 项目的追踪 id 是 UUID v7。 */
const TRACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// 设为 1 时不用 Docker：nest 项目只跑单元测试，构建产物只做不需要数据库的检查。供没有 Docker 的环境使用，如 GitHub
// 的 macOS 运行器。不按检测不到 Docker 自动跳过，否则本地没装 Docker 时测试照样全部通过。
const withoutDocker = process.env.E2E_NO_DOCKER === "1";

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
  stdout: string;
  stderr: string;
  /** 标准输出与标准错误合在一起，用于断言和失败时显示。 */
  output: string;
}

interface RunOptions {
  cwd: string;
  /** 子进程的全部环境变量，默认为 `baseEnv`。 */
  env?: NodeJS.ProcessEnv;
  /** spawnSync 阻塞期间测试框架的超时无法触发，由它终止卡住的子进程。 */
  timeout?: number;
}

function run(
  command: string,
  args: string[],
  { cwd, env = baseEnv, timeout = 60_000 }: RunOptions,
): RunResult {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env, timeout });
  const error = result.error ? `\n${result.error.message}` : "";
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    output: `${result.stdout ?? ""}${result.stderr ?? ""}${error}`.trim(),
  };
}

/** 一次端到端测试共用的打包目录与入口。 */
interface E2eWorkspace {
  workDir: string;
  tarball: string;
  bin: string;
}

const test = baseTest.extend("workspace", { scope: "file" }, ({}, { onCleanup }) => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "nightx-create-e2e-"));
  try {
    const packed = run("pnpm", ["pack", "--pack-destination", workDir], { cwd: packageDir });
    if (packed.status !== 0) {
      throw new Error(`pnpm pack 失败：\n${packed.output}`);
    }
    const name = fs.readdirSync(workDir).find((file) => file.endsWith(".tgz"));
    if (name === undefined) {
      throw new Error(`pnpm pack 没有在 ${workDir} 生成压缩包`);
    }
    const tarball = path.join(workDir, name);
    const unpacked = run("tar", ["-xzf", tarball, "-C", workDir], { cwd: workDir });
    if (unpacked.status !== 0) {
      throw new Error(`解压生成器压缩包失败：\n${unpacked.output}`);
    }
    onCleanup(() => fs.rmSync(workDir, { recursive: true, force: true }));
    return { workDir, tarball, bin: path.join(workDir, "package/dist/create.mjs") };
  } catch (error) {
    fs.rmSync(workDir, { recursive: true, force: true });
    throw error;
  }
});

/** 用 node 直接运行解包后的入口，不经包管理器安装，可以控制 PATH。`env` 覆盖 `baseEnv` 中的同名变量。 */
function create(
  workspace: E2eWorkspace,
  args: string[],
  cwd: string,
  env?: NodeJS.ProcessEnv,
): RunResult {
  return run(process.execPath, [workspace.bin, ...args], {
    cwd,
    env: { ...baseEnv, ...env },
  });
}

/** 用改坏的包副本运行生成器。 */
function createBroken(brokenBin: string, args: string[], cwd: string): RunResult {
  return run(process.execPath, [brokenBin, ...args], { cwd });
}

/**
 * 预期内的失败：退出码为 1，原因写在标准错误中，没有调用栈。reason 是应有的原因，
 * 用来排除在别的检查中失败的情况，否则「文件没有改动」之类的断言照样成立。
 */
function expectFailureInTest(result: RunResult, reason: string): void {
  expect(result.status, result.output).toBe(1);
  expect(result.stderr, result.output).toContain(reason);
  expect(result.output).not.toMatch(/^\s+at /m);
}

// vi.defineHelper 让断言失败指向测试中的调用处。先写函数声明再包装：oxlint 把内联回调中的 expect 误报为独立断言，
// 见 docs/UPSTREAM-ISSUES.md。
const expectFailure = vi.defineHelper(expectFailureInTest);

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
function expectTemplateFiles(projectDir: string, template: string, packageName: string): void {
  const templateDir = path.join(repoRoot, "templates", template);
  for (const file of templateFiles(templateDir)) {
    const actual = fs.readFileSync(path.join(projectDir, file), "utf8");
    const expected = fs.readFileSync(path.join(templateDir, file), "utf8");
    const actualValue: unknown = file === "package.json" ? JSON.parse(actual) : actual;
    const expectedValue: unknown =
      file === "package.json" ? { ...JSON.parse(expected), name: packageName } : expected;
    expect(actualValue, file).toEqual(expectedValue);
  }
}

const expectSameAsTemplate = vi.defineHelper(expectTemplateFiles);

/**
 * 按 package.json 中脚本的参数直接用 node 运行构建产物。经 pnpm 运行时，SIGTERM 发给的是 pnpm，
 * 应用能否收到信号、以什么退出码结束都由 pnpm 决定。
 */
function scriptArgs(projectDir: string, script: "start" | "cli"): string[] {
  const { scripts } = JSON.parse(
    fs.readFileSync(path.join(projectDir, "package.json"), "utf8"),
  ) as {
    scripts: Record<typeof script, string>;
  };
  const [command, ...args] = scripts[script].split(" ");
  expect(command).toBe("node");
  return args;
}

type PortMap = Record<string, { HostIp?: string }[]>;

// 同 templates/nest/test/helpers/global-setup.ts。
function isPortMap(value: unknown): value is PortMap {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).every(
      (bindings) =>
        Array.isArray(bindings) &&
        bindings.every((binding) => typeof binding === "object" && binding !== null),
    )
  );
}

function isLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}

/**
 * 经回环地址连接容器时，端口只绑定 127.0.0.1 的 PostgreSQL 容器，原因与写法同
 * templates/nest/test/helpers/global-setup.ts。
 */
class LoopbackPostgreSqlContainer extends PostgreSqlContainer {
  protected override async beforeContainerCreated(): Promise<void> {
    const { host } = (await getContainerRuntimeClient()).info.containerRuntime;
    if (!isLoopback(host)) return;
    const portBindings: unknown = this.hostConfig.PortBindings;
    if (!isPortMap(portBindings)) {
      throw new Error(
        "testcontainers 写入的端口映射不是 Docker 的 PortMap 结构，无法限定为 127.0.0.1",
      );
    }
    for (const binding of Object.values(portBindings).flat()) {
      binding.HostIp = "127.0.0.1";
    }
  }
}

/** 在容器中用 psql 执行一条语句，返回去掉首尾空白的输出。 */
async function psql(
  container: StartedPostgreSqlContainer,
  database: string,
  statement: string,
): Promise<string> {
  const result = await container.exec([
    "psql",
    "--username",
    container.getUsername(),
    "--dbname",
    database,
    "--tuples-only",
    "--no-align",
    "--command",
    statement,
  ]);
  if (result.exitCode !== 0) {
    throw new Error(`psql 执行失败：${statement}\n${result.output}`);
  }
  return result.stdout.trim();
}

/** 迁移建立的迁移记录表存在时，迁移已经执行过。 */
async function migrated(container: StartedPostgreSqlContainer, database: string) {
  return (
    (await psql(container, database, "select to_regclass('drizzle.__drizzle_migrations')")) !== ""
  );
}

/** 应用的输出逐行解析成 JSON；有一行不是 JSON 就失败，失败信息带上整段输出。 */
function jsonLines(output: string): Record<string, unknown>[] {
  return output
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        throw new Error(`输出中有一行不是 JSON：${line}\n${output}`);
      }
    });
}

/** Node.js 找不到 .env 时写到标准错误的一行提示，不是应用的日志。 */
const ENV_FILE_NOTICE = ".env not found. Continuing without it.\n";

/** 启动日志器或命令写到标准错误的日志。 */
function stderrLogs(result: RunResult): Record<string, unknown>[] {
  return jsonLines(result.stderr.replace(ENV_FILE_NOTICE, ""));
}

/**
 * 命令抛出错误时写到标准错误的日志。fatal 日志之后，Node.js 以文本写出错误报告；从第一行不以 `{` 开头的输出起算作
 * 报告，不解析。之前的日志中混进这样的行时，fatal 日志也被算进报告，断言找不到它。
 */
function failedCommandLogs(result: RunResult): Record<string, unknown>[] {
  const stderr = result.stderr.replace(ENV_FILE_NOTICE, "");
  return jsonLines(stderr.slice(0, stderr.search(/^(?!\{)/m)));
}

/**
 * nest 项目构建之后的检查，检查哪些行为见 CONTRIBUTING.md 的「端到端测试」。进程只带用例给出的环境变量，调用方的
 * `NODE_OPTIONS` 等变量影响不到它。
 */
async function verifyNestApp(projectDir: string): Promise<void> {
  const args = scriptArgs(projectDir, "start");
  const cliArgs = scriptArgs(projectDir, "cli");
  /** 运行构建产物中的命令 `command`，同 `pnpm cli <命令>`。 */
  const cli = (command: string, options: Omit<RunOptions, "cwd">) =>
    run(process.execPath, [...cliArgs, command], { cwd: projectDir, ...options });
  // 应用要求 JWT_SECRET，随机生成。空库中没有管理员时，启动还要读 ADMIN_PASSWORD_HASH，用 .env.example 中开发用的值，
  // 同时检查它是按应用当前的参数计算的：不是时应用启动失败。校验环境变量时就失败的那次启动不带它们，缺管理员的那次重置
  // 只带 JWT_SECRET，应用的其他启动与另一次重置都带上；迁移命令不读它们。
  const { ADMIN_PASSWORD_HASH } = parseEnv(
    fs.readFileSync(path.join(projectDir, ".env.example"), "utf8"),
  );
  const appEnv = { JWT_SECRET: randomBytes(32).toString("base64"), ADMIN_PASSWORD_HASH };

  // spawnSync 没有给子进程输入，标准输入不是终端：命令不提示输入，说明原因后退出，标准输出没有哈希。构建漏了这个命令、
  // 打包后无法运行，或去掉了终端检查（提示等到输入结束，进程以 13 退出）时失败。
  const hashPassword = cli("hash-password", { env: {} });
  expect(hashPassword.status, hashPassword.output).toBe(1);
  expect(hashPassword.stdout).toBe("");
  expect(hashPassword.stderr).toContain("要在终端中运行");

  // LOG_LEVEL 不能设为 fatal，值无效时启动日志器按默认的 log 输出；NEST_LOG_LEVEL 不起作用。
  // 两个都设成 fatal 时，启动日志与配置错误照样输出。
  const invalid = run(process.execPath, args, {
    cwd: projectDir,
    env: { PORT: "abc", LOG_LEVEL: "fatal", NEST_LOG_LEVEL: "fatal" },
  });
  expect(invalid.status, invalid.output).toBe(1);
  // 这时 pino 尚未接管日志，日志由启动日志器输出：普通日志写到标准输出，错误写到标准错误，都是 JSON。
  expect(jsonLines(invalid.stdout), invalid.output).not.toHaveLength(0);
  expect(stderrLogs(invalid), invalid.output).toContainEqual(
    expect.objectContaining({
      level: "error",
      message: expect.stringMatching(/PORT: 无效字符串.*\nLOG_LEVEL: 无效选项/s),
    }),
  );

  // 端口 1 上没有服务，连接立即被拒绝。迁移命令的错误未被捕获，记 fatal 日志后以退出码 1 结束；应用启动时检查迁移
  // 失败，Nest 记下 error 日志后以退出码 1 结束，不监听端口。
  const unreachable = {
    DATABASE_HOST: "127.0.0.1",
    DATABASE_PORT: "1",
    DATABASE_USER: "app",
    DATABASE_PASSWORD: "app",
    DATABASE_NAME: "app",
  };
  const refused = expect.objectContaining({ code: "ECONNREFUSED" });
  const failedMigration = cli("migrate", { env: unreachable });
  expect(failedMigration.status, failedMigration.output).toBe(1);
  expect(failedCommandLogs(failedMigration), failedMigration.output).toContainEqual(
    expect.objectContaining({ level: "fatal", error: refused }),
  );
  const failedStart = run(process.execPath, args, {
    cwd: projectDir,
    env: { PORT: "0", ...unreachable, ...appEnv },
  });
  expect(failedStart.status, failedStart.output).toBe(1);
  expect(stderrLogs(failedStart), failedStart.output).toContainEqual(
    expect.objectContaining({ level: "error", error: refused }),
  );
  expect(jsonLines(failedStart.stdout), failedStart.output).not.toContainEqual(
    expect.objectContaining({ message: expect.stringMatching(/^已启动：/) }),
  );

  if (withoutDocker) return;

  // 版本同 templates/nest/test/helpers/global-setup.ts，是应用支持的最低版本。
  const container = await new LoopbackPostgreSqlContainer("postgres:15-alpine").start();
  onTestFinished(async () => {
    await container.stop();
  });
  /** 连接容器中 app 库的环境变量。`DATABASE_SSL` 不设，用默认值。 */
  const database = {
    DATABASE_HOST: container.getHost(),
    DATABASE_PORT: String(container.getPort()),
    DATABASE_USER: container.getUsername(),
    DATABASE_PASSWORD: container.getPassword(),
    DATABASE_NAME: "app",
  };

  // 同发布流程：新库上先启动应用，它不执行迁移，检查出尚未执行的迁移后以退出码 1 结束；运行迁移命令之后才能启动。
  await psql(container, container.getDatabase(), "create database app");
  const unmigrated = run(process.execPath, args, {
    cwd: projectDir,
    env: { PORT: "0", ...database, ...appEnv },
  });
  expect(unmigrated.status, unmigrated.output).toBe(1);
  expect(stderrLogs(unmigrated), unmigrated.output).toContainEqual(
    expect.objectContaining({ level: "error", message: expect.stringContaining("尚未执行") }),
  );
  expect(await migrated(container, "app")).toBe(false);

  const migration = cli("migrate", { env: database });
  expect(migration.status, migration.output).toBe(0);
  expect(migration.stdout).toBe("");
  expect(stderrLogs(migration), migration.output).toContainEqual(
    expect.objectContaining({ level: "log", context: "Migrations" }),
  );
  expect(await migrated(container, "app")).toBe(true);

  // 迁移命令不创建管理员。不设 ADMIN_PASSWORD_HASH 时，重置管理员密码的命令创建应用时检查初始管理员失败，Nest 不返回
  // 应用，打开的连接池无从关闭；错误未被捕获，进程照样立即以退出码 1 结束。命令捕获错误后只设退出码时，进程等到连接池
  // 的空闲时限（60 秒）才退出，超过这里的时限而失败。
  // LOG_LEVEL 设为 error，检查命令的日志级别同应用：创建应用时 log 级别的日志不输出，fatal 日志照样输出。
  const withoutAdmin = cli("reset-admin-password", {
    env: { ...database, JWT_SECRET: appEnv.JWT_SECRET, LOG_LEVEL: "error" },
    timeout: 30_000,
  });
  expect(withoutAdmin.status, withoutAdmin.output).toBe(1);
  expect(withoutAdmin.stdout).toBe("");
  const withoutAdminLogs = failedCommandLogs(withoutAdmin);
  expect(withoutAdminLogs, withoutAdmin.output).toContainEqual(
    expect.objectContaining({
      level: "fatal",
      context: "Process",
      message: expect.stringContaining("ADMIN_PASSWORD_HASH"),
    }),
  );
  expect(withoutAdminLogs, withoutAdmin.output).not.toContainEqual(
    expect.objectContaining({ level: "log" }),
  );

  // PORT=0 由系统分配端口，实际端口取自启动日志。
  const app = spawn(process.execPath, args, {
    cwd: projectDir,
    env: { PORT: "0", ...database, ...appEnv },
  });
  let exit: { code: number | null; signal: NodeJS.Signals | null } | Error | undefined;
  const closed = new Promise<void>((resolve) => {
    app.once("error", (error) => {
      exit = error;
      resolve();
    });
    app.once("close", (code, signal) => {
      exit ??= { code, signal };
      resolve();
    });
  });
  onTestFinished(async () => {
    if (exit === undefined) app.kill("SIGKILL");
    await closed;
  });
  let stdout = "";
  let stderr = "";
  app.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  app.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  // 最后一段可能还没写完，不解析。
  const logs = () => jsonLines(stdout.slice(0, stdout.lastIndexOf("\n") + 1));

  /** 每 100 毫秒调用一次 `find`，直到它返回值；应用先退出或超时则失败，失败信息带上 `missing` 与应用的输出。 */
  const until = async <T>(
    missing: string,
    find: () => T | undefined | Promise<T | undefined>,
    timeout = 30_000,
  ) => {
    try {
      return await vi.waitUntil(
        async () => {
          const found = await find();
          if (!found && exit !== undefined) {
            const status =
              exit instanceof Error
                ? exit.message
                : `code ${String(exit.code)}，signal ${String(exit.signal)}`;
            throw new Error(`应用已退出（${status}）`);
          }
          return found;
        },
        { interval: 100, timeout },
      );
    } catch (error) {
      throw new Error(
        `${missing}（最多等 ${timeout / 1000} 秒）：${(error as Error).message}\n${stdout}${stderr}`,
        { cause: error },
      );
    }
  };

  const port = await until("没有等到启动日志", () => {
    const started = logs().find((log) => String(log.message).startsWith("已启动："));
    return started && new URL(String(started.message).slice("已启动：".length)).port;
  });
  const request = (url: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${port}${url}`, { ...init, signal: AbortSignal.timeout(5000) });
  // 以用户名与密码登录，再用访问令牌读当前用户，返回响应体。
  const currentUser = async (username: string, password: string): Promise<unknown> => {
    const token = await request("/api/auth/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    expect(token.status).toBe(200);
    const { accessToken } = (await token.json()) as { accessToken: string };
    const me = await request("/api/me", { headers: { authorization: `Bearer ${accessToken}` } });
    expect(me.status).toBe(200);
    return me.json();
  };

  const livez = await request("/livez");
  expect(livez.status).toBe(200);
  await livez.body?.cancel();
  const ready = await request("/readyz");
  expect(ready.status).toBe(200);
  expect(await ready.json()).toMatchObject({ info: { database: { status: "up" } } });

  // 探针不记请求日志，用 /api 下不存在的路径检查追踪 id 与请求日志。日志在响应结束后写出。
  const missing = await request("/api/missing");
  expect(missing.status).toBe(404);
  await missing.body?.cancel();
  const traceId = missing.headers.get("x-trace-id");
  expect(traceId).toMatch(TRACE_ID);
  const logged = await until("没有等到请求日志", () =>
    logs().find((log) => log.traceId === traceId),
  );
  expect(logged).toMatchObject({ req: { url: "/api/missing" }, res: { statusCode: 404 } });

  // 启动时创建了管理员：以 README 所说的开发用密码登录，再用访问令牌读当前用户。.env.example 中的哈希不是这个密码的，
  // 或构建产物中认证的接线有误时失败。
  expect(await currentUser("admin", "Dev-Admin-1")).toMatchObject({
    username: "admin",
    passwordChangeRequired: false,
  });

  // 重置管理员密码：标准输出只有新密码一行，日志写到标准错误，都是 JSON，不含新密码。以新密码登录后须先修改密码。
  const reset = cli("reset-admin-password", { env: { ...database, ...appEnv } });
  expect(reset.status, reset.output).toBe(0);
  expect(reset.stdout, reset.output).toMatch(/^\S+\n$/);
  const newPassword = reset.stdout.trimEnd();
  expect(stderrLogs(reset), reset.output).not.toHaveLength(0);
  expect(reset.stderr, reset.output).not.toContain(newPassword);
  expect(await currentUser("admin", newPassword)).toMatchObject({
    passwordChangeRequired: true,
  });

  // 再启动一个实例监听同一端口：listen() 失败使顶层的 await bootstrap() 拒绝，以 unhandledRejection 上报，
  // 进程退出前记一条 fatal 日志。监听改成会接管错误的 uncaughtException 时，进程不再以 1 退出。
  const occupied = run(process.execPath, args, {
    cwd: projectDir,
    env: { PORT: port, ...database, ...appEnv },
  });
  expect(occupied.status, occupied.output).toBe(1);
  const fatal = jsonLines(occupied.stdout).find((log) => log.level === "fatal");
  expect(fatal, occupied.output).toMatchObject({
    context: "Process",
    params: { origin: "unhandledRejection" },
    error: { code: "EADDRINUSE" },
  });
  // error 的字段同 Nest 的 ConsoleLogger；pino 的错误序列化器再处理一遍时会多出 type。
  expect(fatal?.error, occupied.output).not.toHaveProperty("type");

  // 关闭前的等待期间，就绪探针返回 503，其他请求照常处理。没有注册关闭钩子时进程收到信号立即退出，等不到 503。
  app.kill("SIGTERM");
  const readyz = await until("就绪探针没有返回 503", async () => {
    const response = await request("/readyz").catch(() => undefined);
    if (response?.status === 503) return response;
    await response?.body?.cancel();
    return undefined;
  });
  expect(await readyz.json()).toMatchObject({ status: "shutting_down" });
  const during = await request("/api/missing");
  expect(during.status).toBe(404);
  expect(during.headers.get("x-trace-id")).toMatch(TRACE_ID);
  await during.body?.cancel();

  // 等待结束后关闭 HTTP 服务、执行其余的关闭钩子，进程以同一个信号结束。
  expect(await until("没有退出", () => exit, 15_000)).toEqual({ code: null, signal: "SIGTERM" });
  // 进程结束后标准输出已经完整，包括关闭期间的日志，每行都是 JSON。
  expect(() => jsonLines(stdout)).not.toThrow();
}

describe.for([
  { entry: "npm exec", template: "monorepo", commands: ["build", "check", "test"] },
  {
    entry: "pnpm dlx",
    template: "nest",
    // 请求测试要用 testcontainers 启动数据库，没有 Docker 时只跑单元测试的那一组。
    commands: ["check", withoutDocker ? "test --project unit" : "test", "build"],
    verify: verifyNestApp,
  },
])("经 $entry 生成 $template 项目", ({ entry, template, commands, verify }) => {
  test("文件与模板一致，安装依赖后项目命令通过", async ({ workspace }) => {
    const { tarball, workDir } = workspace;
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
      const result = run("pnpm", command.split(" "), { cwd: projectDir, timeout: 300_000 });
      expect(result.status, `pnpm ${command}\n${result.output}`).toBe(0);
    }
    await verify?.(projectDir);

    // 关掉类型检查时，没有类型错误的项目照样通过上面的 check。临时在根目录放入有类型错误的文件，确认 check 会报告它。
    // 这个错误只在开启 noUncheckedIndexedAccess 时出现：根目录的文件没有对应的 tsconfig 时按 TypeScript 的默认选项检查，不报。
    const typeError = path.join(projectDir, "type-error.ts");
    fs.writeFileSync(
      typeError,
      "const items: string[] = [];\nexport const first: string = items[0];\n",
    );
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
  test("加 --overwrite 时清空非空目录，保留 .git", ({ workspace }) => {
    const { workDir } = workspace;
    const cwd = fs.mkdtempSync(path.join(workDir, "overwrite-"));
    const target = path.join(cwd, "my-app");
    fs.mkdirSync(path.join(target, ".git"), { recursive: true });
    fs.writeFileSync(path.join(target, ".git", "HEAD"), "ref: refs/heads/main\n");
    fs.mkdirSync(path.join(target, "old"));
    fs.writeFileSync(path.join(target, "old", "file.txt"), "");
    fs.writeFileSync(path.join(target, "package.json"), "{}");

    const result = create(workspace, ["my-app", "--template", "nest", "--overwrite"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(fs.readFileSync(path.join(target, ".git", "HEAD"), "utf8")).toBe(
      "ref: refs/heads/main\n",
    );
    expect(projectFiles(target)).toEqual(templateFiles(path.join(repoRoot, "templates", "nest")));
    expectSameAsTemplate(target, "nest", "my-app");
    // 目标目录已经是 git 仓库。
    expect(result.output).not.toContain(GIT_HINT);
  });

  test("只有 .git 的目录视为空目录，不需要 --overwrite", ({ workspace }) => {
    const { workDir } = workspace;
    const cwd = fs.mkdtempSync(path.join(workDir, "git-only-"));
    const target = path.join(cwd, "my-app");
    fs.mkdirSync(path.join(target, ".git"), { recursive: true });

    const result = create(workspace, ["my-app", "--template", "nest"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(fs.existsSync(path.join(target, ".git"))).toBe(true);
    expect(fs.existsSync(path.join(target, "package.json"))).toBe(true);
  });

  test("位于已有 git 仓库内时不提示 git 初始化", ({ workspace }) => {
    const { workDir } = workspace;
    const cwd = fs.mkdtempSync(path.join(workDir, "inside-repo-"));
    expect(run("git", ["init"], { cwd }).status).toBe(0);

    const result = create(workspace, ["my-app", "--template", "nest"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain(GIT_HINT);
  });

  test("项目目录是指向非空目录的符号链接时，加 --overwrite 生成到它指向的目录", ({ workspace }) => {
    const { workDir } = workspace;
    const cwd = fs.mkdtempSync(path.join(workDir, "symlink-"));
    const real = path.join(cwd, "real");
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, "old.txt"), "");
    fs.symlinkSync("real", path.join(cwd, "my-app"));

    const result = create(workspace, ["my-app", "--template", "nest", "--overwrite"], cwd);
    expect(result.status, result.output).toBe(0);
    expect(fs.lstatSync(path.join(cwd, "my-app")).isSymbolicLink()).toBe(true);
    expect(projectFiles(real)).toEqual(templateFiles(path.join(repoRoot, "templates", "nest")));
    expectSameAsTemplate(real, "nest", "my-app");
  });

  test("目录名不能用作包名时，非交互环境中自动转换包名", ({ workspace }) => {
    const { workDir } = workspace;
    const cwd = fs.mkdtempSync(path.join(workDir, "package-name-"));
    // 以 - 开头的目录名放在 -- 之后，否则会被当作选项。
    const result = create(workspace, ["--template", "nest", "--", "-My App"], cwd);
    expect(result.status, result.output).toBe(0);
    expectSameAsTemplate(path.join(cwd, "-My App"), "nest", "my-app");
    // 下一步里的 cd 命令可以直接复制运行：带空格的路径加引号，以 - 开头的路径加 ./。
    expect(result.output).toContain("cd './-My App'");
  });
});

describe("参数、环境或目标目录不满足要求时退出，不改动文件", () => {
  test.for([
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
  ])("参数：$name", ({ args, reason }, { workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "args-"));
    expectFailure(create(workspace, args, cwd), reason);
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  test.for(["file", "file/my-app"])("目标路径 %s 经过已有的文件", (target, { workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "file-"));
    fs.writeFileSync(path.join(cwd, "file"), "keep");
    expectFailure(create(workspace, [target, "--template", "nest"], cwd), "「file」已存在");
    expect(fs.readdirSync(cwd)).toEqual(["file"]);
    expect(fs.readFileSync(path.join(cwd, "file"), "utf8")).toBe("keep");
  });

  test.for(["link", "link/my-app"])("目标路径 %s 经过失效的符号链接", (target, { workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "dangling-"));
    fs.symlinkSync("missing", path.join(cwd, "link"));
    expectFailure(
      create(workspace, [target, "--template", "nest"], cwd),
      "「link」是失效的符号链接",
    );
    expect(fs.readdirSync(cwd)).toEqual(["link"]);
    expect(fs.readlinkSync(path.join(cwd, "link"))).toBe("missing");
  });

  // 读取路径失败时，报错带上系统给出的原因，这里是 ELOOP。
  test("目标路径是循环的符号链接", ({ workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "loop-"));
    fs.symlinkSync("loop", path.join(cwd, "loop"));
    expectFailure(create(workspace, ["loop", "--template", "nest"], cwd), "ELOOP");
    expect(fs.readdirSync(cwd)).toEqual(["loop"]);
    expect(fs.readlinkSync(path.join(cwd, "loop"))).toBe("loop");
  });

  // 路径上的条目读不出来、又不是不存在时（这里一段超过 255 字节，ENAMETOOLONG），报告无法读取，不当作不存在去新建目录。
  test("目标路径中有一段过长", ({ workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "long-"));
    expectFailure(
      create(workspace, [`${"a".repeat(256)}/my-app`, "--template", "nest"], cwd),
      "无法读取",
    );
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  test("目标目录不为空且没有 --overwrite", ({ workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "non-empty-"));
    fs.mkdirSync(path.join(cwd, "my-app"));
    fs.writeFileSync(path.join(cwd, "my-app", "keep.txt"), "");
    expectFailure(create(workspace, ["my-app", "--template", "nest"], cwd), "不为空");
    expect(fs.readdirSync(path.join(cwd, "my-app"))).toEqual(["keep.txt"]);
  });

  test("目标目录包含当前目录，即使加了 --overwrite", ({ workspace }) => {
    const outer = fs.mkdtempSync(path.join(workspace.workDir, "ancestor-"));
    const cwd = path.join(outer, "inner");
    fs.mkdirSync(cwd);
    expectFailure(
      create(workspace, ["..", "--template", "nest", "--overwrite"], cwd),
      "包含当前目录",
    );
    expect(fs.readdirSync(outer)).toEqual(["inner"]);
  });

  test.for<{ name: string; scripts: Record<string, string>; reason: string }>([
    { name: "找不到 pnpm", scripts: {}, reason: "没有可用的 pnpm" },
    {
      name: "pnpm 低于 12",
      scripts: { pnpm: "#!/bin/sh\necho 11.28.6\n" },
      reason: "当前 pnpm 是 11.28.6",
    },
  ])("pnpm：$name", ({ scripts, reason }, { workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "pnpm-"));
    const pathDir = fs.mkdtempSync(path.join(workspace.workDir, "bin-"));
    for (const [name, content] of Object.entries(scripts)) {
      fs.writeFileSync(path.join(pathDir, name), content, { mode: 0o755 });
    }
    expectFailure(
      create(workspace, ["my-app", "--template", "nest"], cwd, { PATH: pathDir }),
      reason,
    );
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  // spawnSync 没有给子进程输入，子进程的标准输入一开始就结束了。
  test("提问时输入结束，按取消退出", ({ workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "input-ended-"));
    expectFailure(create(workspace, ["--interactive"], cwd), "已取消");
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  test("确认是否清空时输入结束，不删除文件", ({ workspace }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "input-ended-"));
    fs.mkdirSync(path.join(cwd, "my-app"));
    fs.writeFileSync(path.join(cwd, "my-app", "keep.txt"), "");
    expectFailure(
      create(workspace, ["my-app", "--template", "nest", "--interactive"], cwd),
      "已取消",
    );
    expect(fs.readdirSync(path.join(cwd, "my-app"))).toEqual(["keep.txt"]);
  });
});

const brokenTest = test.extend("brokenBin", { scope: "file" }, ({ workspace }) => {
  // 改坏包副本中 nest 模板的 package.json，生成在复制完模板之后失败。
  const brokenDir = path.join(workspace.workDir, "broken-package");
  fs.cpSync(path.join(workspace.workDir, "package"), brokenDir, { recursive: true });
  fs.writeFileSync(path.join(brokenDir, "dist", "templates", "nest", "package.json"), "{");
  return path.join(brokenDir, "dist", "create.mjs");
});

describe("写入失败时删除本次写入的文件", () => {
  brokenTest("项目目录及其上级目录是新建的", ({ workspace, brokenBin }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "rollback-"));
    expectFailure(
      createBroken(brokenBin, ["a/b/my-app", "--template", "nest"], cwd),
      "已删除本次写入的文件",
    );
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  brokenTest("项目目录原本只有 .git", ({ workspace, brokenBin }) => {
    const cwd = fs.mkdtempSync(path.join(workspace.workDir, "rollback-"));
    const target = path.join(cwd, "my-app");
    fs.mkdirSync(path.join(target, ".git"), { recursive: true });
    fs.writeFileSync(path.join(target, ".git", "HEAD"), "ref: refs/heads/main\n");
    expectFailure(
      createBroken(brokenBin, ["my-app", "--template", "nest"], cwd),
      "已删除本次写入的文件",
    );
    expect(fs.readdirSync(target)).toEqual([".git"]);
    expect(fs.readFileSync(path.join(target, ".git", "HEAD"), "utf8")).toBe(
      "ref: refs/heads/main\n",
    );
  });
});

test("压缩包附带生成器与被打包依赖的许可证", ({ workspace }) => {
  // 包目录的 LICENSE 另外写明模板文件以 CC0 1.0 发布。包目录没有许可证文件时，
  // pnpm 打包时改放工作区根目录只含 MIT 的 LICENSE。
  expect(fs.readFileSync(path.join(workspace.workDir, "package", "LICENSE"), "utf8")).toBe(
    fs.readFileSync(path.join(packageDir, "LICENSE"), "utf8"),
  );
  const licenses = fs.readFileSync(
    path.join(workspace.workDir, "package", "dist", "THIRD-PARTY-LICENSES.md"),
    "utf8",
  );
  // 生成器直接导入的依赖。
  for (const name of ["@clack/prompts", "std-env", "validate-npm-package-name"]) {
    expect(licenses).toContain(name);
  }
});
