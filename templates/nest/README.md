# NestJS 项目

由 `@nightx/create` 的 nest 模板生成：单包 NestJS 项目，带配置校验、请求上下文、结构化日志与健康检查，工具链统一使用 Vite+。

## 环境要求

需要 pnpm 12 或更高版本。`package.json` 的 `devEngines` 固定 pnpm 与 Node.js 的版本：

- `devEngines.packageManager`：运行的 pnpm 版本与声明不符时，pnpm 下载并改用声明的版本。更早的 pnpm 不能可靠地切换：pnpm 10 及更早的版本不会切换，而是用自身版本安装；pnpm 11 的部分版本切换时会改写锁文件，或装出无法运行的 pnpm 12。
- `devEngines.runtime`：`pnpm install` 下载声明版本的 Node.js，并在锁文件中记录确切版本和各平台安装包的校验值。经 pnpm 运行的脚本都使用这份 Node.js。终端里直接执行的 `node` 是用 pnpm 全局安装的 Node.js 时，pnpm 的全局命令按 `devEngines.runtime` 同样切换到这个版本（由 pnpm 的 `globalShims` 设置控制，默认开启）；mise、系统包管理器等其他方式安装的 `node` 不受影响。

`vp`（Vite+）是项目本地依赖，不需要全局安装。

不要在 pnpm 的全局配置中设置 `runtimeOnFail`。它优先于 `devEngines.runtime.onFail`：设为 `error` 或 `ignore` 时，pnpm 不再下载 Node.js，改用本机已有的版本：普通安装会删除锁文件中的 Node.js 记录，锁文件因此在不同机器之间来回改动；冻结安装（CI 中默认如此）则因锁文件与配置不符而失败。

## 快速开始

```bash
pnpm install # 安装依赖；首次安装时下载声明版本的 Node.js
pnpm dev     # 启动开发服务，默认端口 3000
```

| 命令         | 作用                                                                    |
| ------------ | ----------------------------------------------------------------------- |
| `pnpm dev`   | 用 `vpx --watch` 直接运行 TypeScript 源码，改动后自动重启；不做类型检查 |
| `pnpm check` | 格式、lint 与类型检查                                                   |
| `pnpm test`  | 运行单元测试与请求测试                                                  |
| `pnpm build` | 用 `vp pack` 打包成 `dist/main.mjs`，依赖保持外部引用，附源码映射       |
| `pnpm start` | 运行构建产物；开启源码映射，错误栈中的位置指向 `src/` 下的源码          |

## 目录结构

```
package.json            脚本；devEngines 固定 pnpm 与 Node.js 的版本
pnpm-workspace.yaml     Vite+ 工具链版本（catalog）与依赖覆盖
tsconfig.json           TypeScript 编译选项
vite.config.ts          格式化、lint、类型检查与打包配置
.env.example            环境变量示例
src/
  main.ts               入口：解析配置，创建、设置并启动应用
  app.module.ts         根模块
  app.setup.ts          main.ts 与测试共用的应用设置
  core/                 横切的基础设施
    config/             环境变量校验与 AppConfig
    context/            请求上下文与追踪 id
    logging/            日志配置
  modules/              功能模块
    health/             健康检查
test/                   请求测试
  helpers/              创建测试应用、收集日志
```

- `src/core` 供 `src/modules` 使用，不能反过来导入 `src/modules`，lint 报错拦截。
- 项目使用 ESM（`"type": "module"`）。

## 环境变量

| 变量          | 默认值         | 说明                                                          |
| ------------- | -------------- | ------------------------------------------------------------- |
| `PORT`        | `3000`         | 监听的端口，0 到 65535 的整数；0 表示由系统分配。监听所有网卡 |
| `TRUST_PROXY` | 不信任任何代理 | 部署在反向代理之后时填写代理的地址或网段，见下文              |

- 启动时用 zod 校验，值无效时进程退出，错误信息指出变量名。值为空字符串的变量视为未设置。
- `pnpm dev` 与 `pnpm start` 读取项目根目录的 `.env`，可由 `.env.example` 复制得到；环境中已设置的变量优先。直接运行 `node dist/main.mjs` 时不读取 `.env`。`.env` 由 Node.js 解析，规则与 dotenv 有差异：不支持 `KEY: value` 写法，引号内不支持转义的引号。
- `TRUST_PROXY` 写代理的地址、网段（如 `10.0.0.0/8`）或 `loopback`、`linklocal`、`uniquelocal`，多个用逗号分隔。来自这些地址的请求，客户端地址 `req.ip` 取自 `X-Forwarded-For`；不设置时，`req.ip` 是直接连接的地址，在代理之后就是代理的地址。不支持写 `true`：全部信任时客户端能伪造地址。值无效（包括 `true`）时，启动失败并报 `invalid IP address`。
- 新加变量时，在 `src/core/config/app-config.ts` 的 zod 结构与 `AppConfig` 中各加一项。其他代码注入 `AppConfig` 读取配置，不直接读 `process.env`。

## 后端约定

### 应用的组装

- `main.ts` 先解析环境变量，同一个 `AppConfig` 交给 `AppModule.forRoot(config)` 全局提供，也用来创建 NodeAdapter。
- 只能写在应用实例上、模块里注册不了的设置，都放在 `app.setup.ts`：创建 NodeAdapter 的函数、应用选项与 `setupApplication()`。测试调用同一组函数，与生产走同一套接线；这类设置写在 `main.ts` 里，测试就测不到。
- 全局的守卫、管道、拦截器与过滤器在模块里用 `APP_GUARD`、`APP_PIPE`、`APP_INTERCEPTOR`、`APP_FILTER` 注册，不用 `app.useGlobal*()`：模块里注册的，测试导入 `AppModule` 时自动带上。

### HTTP 适配器

- 使用 `@nestjs/platform-node` 的 NodeAdapter，不装 Express 与 Fastify。测试中创建应用也要传入 NodeAdapter，不传时会创建 Express 应用，而项目未安装 `@nestjs/platform-express`；`test/helpers` 已经这样做。
- 与 Express 的行为差异：路由按匹配精确度排序，路径区分大小写，路由处理器返回的字符串以 `text/plain` 发送，带 `__proto__` 键的 JSON 请求体会被拒绝。完整列表见 NestJS 文档的 [Node adapter](https://docs.nestjs.com/http/performance#node-adapter)。

### 请求上下文与追踪 id

- 每个入口有一份上下文，由 nestjs-cls 保存，类型是 `src/core/context/app-context.ts` 的 `AppContext`：`traceId`、`clientIp`、`userAgent`。注入 `ClsService<AppContext>` 读写。
- HTTP 请求的上下文由 `setupApplication()` 挂载的中间件建立。它在应用初始化之前用 `app.use()` 挂载，先于请求体解析器与模块注册的中间件执行，请求体无法解析的请求也有上下文。
- 中间件为每个请求生成追踪 id，写进响应头 `X-Trace-Id`、上下文的 `traceId` 与请求日志；不采用客户端传来的同名请求头。追踪 id 是 16 个随机字节的 32 位小写十六进制，与 W3C Trace Context 的 trace-id 格式相同。
- 请求之外（如定时任务）没有上下文，`get()` 返回 `undefined`，`set()` 抛出错误。先用 `ClsService.run()` 建立上下文，再设置追踪 id：

  ```ts
  await this.cls.run(async () => {
    this.cls.set("traceId", generateTraceId());
    await this.runJob();
  });
  ```

### 日志

- nestjs-pino 输出 JSON，每行一条。启动阶段的日志先缓存（`bufferLogs`），换成 pino 后再输出。
- 每条日志的顶层带当前上下文的 `traceId` 与 `clientIp`；上下文之外的日志（如启动日志）没有这两个字段。
- 每个请求结束时记一条请求日志，带请求、响应与响应时间；5xx 与出错的请求记为 `error` 级别。
- 请求日志隐藏 `Authorization`、`Cookie` 请求头与 `Set-Cookie` 响应头，值换成 `[已隐藏]`。要隐藏更多字段，加到 `src/core/logging/logger-params.ts` 的 `redact.paths`。
- 成功的探针请求不记请求日志，失败的照常记录。
- 请求体无法解析（如 JSON 无效）的请求没有请求日志：pino-http 由模块注册，在请求体解析器之后执行。这类请求的响应仍带 `X-Trace-Id`。

### 健康检查与停机

- `GET /livez` 是存活探针，只反映进程本身，不检查数据库等外部依赖：否则依赖出故障时，Kubernetes 会反复重启所有 Pod。
- `GET /readyz` 是就绪探针，依赖的检查放在这里，失败时 Pod 暂时不接收流量。目前与 `/livez` 相同。
- 由 `@nestjs/terminus` 实现，通过时返回 200，失败时返回 503。Kubernetes 只看状态码，配置示例：

  ```yaml
  livenessProbe:
    httpGet:
      path: /livez
      port: 3000
  readinessProbe:
    httpGet:
      path: /readyz
      port: 3000
  ```

  启动较慢时，再用 `/livez` 配置 `startupProbe`，并调大它的 `failureThreshold`。

- `main.ts` 调用 `app.enableShutdownHooks()`，收到 `SIGTERM` 等信号时执行 `onModuleDestroy()` 等关闭钩子，不开启时这些钩子不会执行。测试中不开启，用 `app.close()` 收尾：每个应用都会在进程上注册信号监听，同一进程里的应用多了会触发监听器过多的警告。
- 关闭时，已在处理的请求照常完成，关闭过程中进来的新请求得到 503（应用选项 `return503OnClosing`）。Kubernetes 把 Pod 从 Service 中摘除与发送 `SIGTERM` 同时进行，文档不保证摘除先完成；发布时观察到少量请求失败，再在 `preStop` 中等待几秒。

### 依赖注入

oxc 生成装饰器元数据时没有类型信息，部分写法的结果与 `tsc` 不同。按以下规则写注入：

| 场景               | 规则                                                    | 违反时的结果                                                                                         | 怎样发现                                   |
| ------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 注入类             | 用普通 `import` 导入该类                                | `import type` 导入的类在元数据中变成 `Object`，启动时报 `UnknownDependenciesException`               | 启动或测试时报错                           |
| 注入接口或配置对象 | 用 `@Inject(TOKEN)` 指定令牌，类型用 `import type` 导入 | 用普通 `import` 导入接口时，`vp pack` 报 `MISSING_EXPORT`                                            | tsrs 报 `TS1484`（`verbatimModuleSyntax`） |
| 循环依赖           | 不写循环依赖，出现时重构                                | 模块加载时抛出 `ReferenceError`。`forwardRef()` 也避免不了：参数类型是类时，元数据仍在类定义前引用它 | oxlint 的 `import/no-cycle`                |
| 枚举               | 不把枚举用作注入类型                                    | 不报错，元数据是枚举对象本身，而不是 `String` 或 `Number`                                            | 没有自动检查                               |

不要开启 oxlint 的 `typescript/consistent-type-imports`：它的自动修复会把注入用的类改成 `import type`，违反第一条。

## 测试

- 单元测试命名为 `*.test.ts`，放在被测源码旁边；请求测试放在 `test/`。`pnpm test` 一次运行两者。
- 请求测试用 `test/helpers/test-app.ts` 的 `createAppTest()` 创建 `test`，它按传入的环境变量创建应用，提供 `app` 与 `logs` 两个夹具。应用与 `main.ts` 走同一套设置，只是不监听端口，用 `app.inject()` 发请求；日志写进 `logs.lines`，每条解析为一个对象：

  ```ts
  const test = createAppTest({ TRUST_PROXY: "loopback" });

  test("请求 /missing 记录请求日志", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/missing" });
    const traceId = response.headers["x-trace-id"];
    expect(logs.lines.find((line) => line.traceId === traceId)).toMatchObject({
      res: { statusCode: 404 },
    });
  });
  ```

- 一个测试文件只建一个应用，文件中的用例共用，全部结束后关闭。nestjs-pino 在模块级只保留一个 pino-http 实例，靠 Vitest 默认的按文件隔离才不会在文件之间串用，所以不要设置 `isolate: false`。
- NestJS 的 `CapturingLogger` 收不到 pino 写出的日志，断言日志用 `logs`。

## 工具链约定

### Vite+ 依赖与配置

- Vite+ 内置 Vite、Rolldown、tsdown、Vitest、Oxlint、Oxfmt、tsrs 与 oxc-node，这些组件随 `vite-plus` 整体升级。不要单独安装 `vite`、`vitest`、`oxlint`、`oxfmt` 或 `typescript`。
- `vite-plus` 与 `tsrs` 在 `devDependencies` 中写作 `"catalog:"`，版本由 `pnpm-workspace.yaml` 的 `catalog` 提供。
- 代码从 `vite-plus`、`vite-plus/test` 导入，不直接从 `vite`、`vitest` 导入。`vite.config.ts` 中的 `vite-plus/prefer-vite-plus-imports` 规则会报错拦截。
- `pnpm-workspace.yaml` 的 `vite@*` 覆盖把所有 `vite` 依赖（包括插件声明的 peer 依赖）解析到 Vite+ 内核 `@voidzero-dev/vite-plus-core`，只保留一份 Vite。去掉它，插件会另装一份上游 Vite，与 `vp` 加载的不是同一个模块实例，跨副本的 `instanceof` 判断会失效。
- 引入带非可选 `vitest` peer 依赖的包（如 `@vitest/coverage-v8`）或使用浏览器测试模式时，在 `devDependencies` 中声明 `vitest`，并在 `pnpm-workspace.yaml` 的 `overrides` 中加 `vitest@*`，固定为 Vite+ 内置的版本。
- 不开启 `pack.exports`：它会在构建时改写 `package.json`。

### TypeScript

- 类型检查由 Vite+ 内置的 tsrs（TypeScript 7.1 的 Rust 移植）完成，`vp check` 在 lint 的同时报告类型错误。
- 另装与 Vite+ 内置版本相同的 `tsrs`，供编辑器语言服务使用，路径为 `node_modules/tsrs/tsdk`。
- 不安装 `typescript` 包：类型检查与编辑器语言服务都由 tsrs 提供。不使用 Nest CLI。
- `verbatimModuleSyntax` 已开启：只作类型使用的导入必须写成 `import type`。
- 相对导入写源文件的真实后缀 `.ts`（`allowImportingTsExtensions`），与 Node.js 直接运行 TypeScript 时的要求一致；oxlint 的 `import/extensions` 报错拦截其他写法。
- NestJS 使用旧式的实验装饰器：TC39 标准装饰器不支持参数装饰器，`@Inject()`、`@Body()` 都写不出来。所以开启 `experimentalDecorators` 与 `emitDecoratorMetadata`，后者生成依赖注入所需的参数类型元数据，关闭后注入的服务是 `undefined`。`reflect-metadata` 由 `@nestjs/core` 导入，入口不必再导入。
- oxlint 另外开启 `typescript/no-floating-promises`，拦住漏写的 `await`。
- `skipLibCheck` 保持为 `true`，原因见[已知上游问题](#已知上游问题)。
- 不使用 TypeScript 7 已移除的选项，如 `baseUrl`、`moduleResolution: node10`。

## 升级

每次升级后运行两次 `pnpm install`，确认第二次不再改动 `pnpm-lock.yaml`，再运行 `pnpm check`。

- **Node.js：** 运行 `pnpm runtime set node latest`，它会把 `devEngines.runtime` 改为 Node.js 最新的稳定版本，并更新锁文件。
- **pnpm：** 运行 `pnpm self-update`，它会把 `devEngines.packageManager` 改为新版本。
- **Vite+：** 先运行 `pnpm view vite-plus@<版本> dependencies --json`，查出该版本依赖的 `vite`、`tsrs`、`vitest`。然后在 `pnpm-workspace.yaml` 中同时修改：
  - `catalog.vite-plus`：改为目标版本；
  - `catalog.vite`：改为输出中 `vite` 的值，即 `npm:@voidzero-dev/vite-plus-core@<内核版本>`；
  - `catalog.tsrs`：改为输出中 `tsrs` 的版本，去掉前缀 `=`，让编辑器与 `vp check` 使用同一个 tsrs；
  - 如果声明了 `vitest`：`overrides` 中的 `vitest@*` 改为输出中 `vitest` 的版本。

  安装后用 `pnpm exec vp toolchain` 核对。`vite-plus` 与 `vite` 别名的版本不匹配时，Vite+ 会在运行 Vite 命令前停止，并提示运行 `vp migrate`。

## 已知上游问题

下列问题影响本项目当前的配置。升级相关依赖时逐条复查；问题修复后删除对应条目，并撤销它要求的规避措施。状态核对于 2026-11-28。

### 关闭 `skipLibCheck` 时 Drizzle 的声明文件报错

- **跟踪：** [drizzle-team/drizzle-orm#6728](https://github.com/drizzle-team/drizzle-orm/issues/6728)（OPEN）。
- **影响：** `skipLibCheck: false` 时，导入 Drizzle 1.0.0-rc.6 的 `drizzle-orm/pg-core` 即因声明文件缺少类型而无法通过类型检查。
- **处置：** `tsconfig.json` 开启 `skipLibCheck`，不要关闭它。
- **复查：** issue 关闭，或 Drizzle 发布新版本。

### 安装时提示 `yuku-core`、`yuku-parser` 已弃用

- **影响：** Vite+ 内核 `@voidzero-dev/vite-plus-core` 8.3.8001 依赖这两个包。它们因上游合并为 `yuku` 包而标记弃用，`pnpm install` 因此打印 `2 deprecated subdependencies found`。弃用说明称现有安装可以继续使用，但不再修复。
- **处置：** 无需处理，不覆盖它们的版本。
- **复查：** 升级 vite-plus 时。
