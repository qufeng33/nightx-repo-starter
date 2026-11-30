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

| 命令         | 作用                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`   | 用 `vpx --watch` 直接运行 TypeScript 源码，日志经 pino-pretty 格式化；改动后以 `SIGINT` 重启，不经过停机前的等待；不做类型检查 |
| `pnpm check` | 格式、lint 与类型检查                                                                                                          |
| `pnpm test`  | 运行单元测试与请求测试                                                                                                         |
| `pnpm build` | 用 `vp pack` 打包成 `dist/main.mjs`，依赖保持外部引用，附源码映射                                                              |
| `pnpm start` | 运行构建产物；开启源码映射，错误栈中的位置指向 `src/` 下的源码                                                                 |

## 目录结构

```
package.json            脚本；devEngines 固定 pnpm 与 Node.js 的版本
pnpm-workspace.yaml     Vite+ 工具链版本（catalog）与依赖覆盖
tsconfig.json           TypeScript 编译选项
vite.config.ts          格式化、lint、类型检查与打包配置
.env.example            环境变量示例
.pino-prettyrc.json     pnpm dev 格式化日志的设置
src/
  main.ts               入口：创建、设置并启动应用
  app.module.ts         根模块
  app.setup.ts          main.ts 与测试共用的应用设置
  core/                 横切的基础设施
    config/             环境变量的校验
    context/            请求上下文与追踪 id
    logging/            日志配置
    validation/         zod 的全局设置
  modules/              功能模块
    health/             健康检查
test/                   请求测试
  helpers/              创建测试应用、收集日志
```

- `src/core` 供 `src/modules` 使用，不能反过来导入 `src/modules`，lint 报错拦截。
- 文件名照 Nest 的写法：Nest 的构件写成 `<名称>.<类型>.ts`，如 `health.module.ts`、`health.controller.ts`、`context.middleware.ts`；交给 `forRootAsync()` 的参数工厂写成 `<名称>.config.ts`，如 `logging.config.ts`。`env.validation.ts` 取自 Nest 的配置文档，`app.setup.ts` 与 `app.module.ts` 并列。其他文件只用名称，如 `app-context.ts`、`zod-locale.ts`。`.interface.ts` 只放类型，`app-context.ts` 还有生成追踪 id 的函数，所以不用这个后缀。
- 项目使用 ESM（`"type": "module"`）。

## 环境变量

| 变量        | 默认值 | 说明                                                                                                                 |
| ----------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| `PORT`      | `3000` | 监听的端口，0 到 65535 的十进制整数；0 表示由系统分配。监听所有网卡                                                  |
| `LOG_LEVEL` | `log`  | 输出这一级及以上的日志。取值是 Nest 的级别名，由低到高为 `verbose`、`debug`、`log`、`warn`、`error`，见[日志](#日志) |

- 启动时由 `@nestjs/config` 的 `ConfigModule` 读取进程的环境变量，用 `src/core/config/env.validation.ts` 的 `envSchema`（zod）校验。值无效时进程退出，错误信息逐行列出变量名与原因，不含变量的值：

  ```
  环境变量无效：
  PORT: 无效字符串：必须满足正则表达式 /^\d+$/
  ```

  未设置的必填变量报「未设置」，值为空字符串的变量一律报「不能为空」，所以不用的可选变量删掉或注释掉这一行，不要留空。这时 pino 尚未接管日志，错误由启动日志器记成一条 JSON 日志，写到标准错误，见[日志](#日志)。

- 校验写成 `ConfigModule` 的 `validate` 函数（`validateEnv()`），不用 `validationSchema`：后者也接受 zod 的 schema，但错误信息的前缀固定为英文 `Config validation error: `，也不能只对环境变量使用「未设置」「不能为空」这两条消息。

- `pnpm dev` 与 `pnpm start` 读取项目根目录的 `.env`，可由 `.env.example` 复制得到；环境中已设置的变量优先。直接运行 `node dist/main.mjs` 时不读取 `.env`，`ConfigModule` 自己也不读（`ignoreEnvFile`）。`.env` 由 Node.js 解析，规则与 dotenv 有差异：不支持 `KEY: value` 写法，引号内不支持转义的引号。找不到 `.env` 时，Node.js 向标准错误写一行文本 `.env not found. Continuing without it.`，它不是应用的日志。
- 新加变量时，在 `envSchema` 中加一项。字符串变量写 `.min(1)` 或更严格的规则（如 `z.url()`、`z.enum()`），否则空字符串被当作合法值，`env.validation.test.ts` 会因此失败。自定义的错误消息不要写入变量的值：`validateEnv()` 原样输出消息，值可能是密钥。
- 读取配置时注入 `ConfigService<EnvironmentVariables, true>`，用 `get("PORT", { infer: true })` 取值，所在模块导入 `ConfigModule`；不直接读 `process.env`。唯一的例外是 `main.ts` 的启动日志器：它在配置校验之前创建，直接取 `LOG_LEVEL`，见[日志](#日志)。泛型写在注入处：不写时 `get()` 接受任意键、返回 `any`；写成类型别名再注入时，别名只能用 `import type` 导入，启动时报找不到依赖，见[依赖注入](#依赖注入)。

## 后端约定

### 应用的组装

- `AppModule` 的 `@Module()` 列出全部模块，写法同 NestJS 官方的模板。配置是例外：`AppModule.forRoot(options)` 由调用方传入 `ConfigModule.forRoot()` 的选项。`main.ts` 传入读取并校验进程环境变量的选项；测试经 `load` 传入各文件的配置，并设置 `skipProcessEnv`，配置不取自也不写入 `process.env`。`ConfigModule.forRoot()` 在调用时就读取、校验 `process.env`，并把默认值写回 `process.env`，写在 `@Module()` 里时导入根模块就会执行，测试无法按文件换配置。
- 只能写在应用实例上、模块里注册不了的设置，都放在 `app.setup.ts`：NodeAdapter 的选项与 `setupApplication()`。测试调用同一组函数，与生产走同一套接线；这类设置写在 `main.ts` 里，测试就测不到。
- zod 的校验消息用中文：`src/core/validation/zod-locale.ts` 调用 `z.config(z.locales.zhCN())`，这是整个进程的全局设置。`main.ts` 最先导入它，测试由 `vite.config.ts` 的 `test.setupFiles` 导入；新加的入口（如迁移脚本）也要最先导入它。
- 全局的守卫、管道、拦截器与过滤器在模块里用 `APP_GUARD`、`APP_PIPE`、`APP_INTERCEPTOR`、`APP_FILTER` 注册，不用 `app.useGlobal*()`：模块里注册的，测试导入 `AppModule` 时自动带上。

### 路由

- 业务路由都在 `/api` 下：`setupApplication()` 设置全局前缀，控制器的路径不写前缀，如 `@Controller("users")` 的路由是 `/api/users`。
- 两个探针 `/livez`、`/readyz` 不带前缀，没有追踪 id，也不记请求日志，见[健康检查与停机](#健康检查与停机)。
- `/api` 与探针以外的路径返回 404，同样没有追踪 id 与请求日志。

### HTTP 适配器

- 使用 `@nestjs/platform-node` 的 NodeAdapter，不装 Express 与 Fastify。测试中创建应用也要传入 NodeAdapter，不传时会创建 Express 应用，而项目未安装 `@nestjs/platform-express`；`test/helpers` 已经这样做。
- 与 Express 的行为差异：路由按匹配精确度排序，路径区分大小写，路由处理器返回的字符串以 `text/plain` 发送，带 `__proto__` 键的 JSON 请求体会被拒绝。完整列表见 NestJS 文档的 [Node adapter](https://docs.nestjs.com/http/performance#node-adapter)。
- NodeAdapter 以 `trustProxy: true` 创建（`app.setup.ts` 的 `nodeAdapterOptions`），信任所有来源的转发头：客户端地址 `req.ip` 取 `X-Forwarded-For` 中最左边的地址，没有该请求头时为连接的对端地址；`req.protocol`、`req.secure`、`req.hostname` 同样取自 `X-Forwarded-Proto`、`X-Forwarded-Host` 的第一个值。这些值是否真实由部署链路保证，部署时要满足：
  - 直接接收客户端连接的最外层代理用连接地址覆盖 `X-Forwarded-For`，其后的代理追加而不覆盖。nginx 写 `proxy_set_header X-Forwarded-For $remote_addr;`；写成 `$proxy_add_x_forwarded_for` 时保留客户端发来的值，最左边的地址由客户端决定。
  - 最外层代理也用自己的值覆盖 `X-Forwarded-Proto` 与 `X-Forwarded-Host`，其后的代理原样转发。nginx 写 `proxy_set_header X-Forwarded-Proto $scheme;` 与 `proxy_set_header X-Forwarded-Host $host;`；不写时 nginx 原样转发客户端发来的这两个请求头，协议与主机名由客户端决定。模板本身只用 `req.ip`（日志的 `clientIp`），不读协议与主机名；按它们判断 HTTPS 或生成地址的代码依赖这一条。
  - 应用的端口只经这条链路访问。能直接访问端口的客户端可以伪造这些请求头，日志中的 `clientIp` 与按它做的判断都不可信。
  - 满足不了时，把 `nodeAdapterOptions` 的 `trustProxy` 改为各层代理的地址或网段，写法见 NestJS 文档的 [Node adapter options](https://docs.nestjs.com/http/performance#node-adapter-options)。

### 请求上下文与追踪 id

- 每个入口有一份上下文，由 nestjs-cls 保存，类型是 `src/core/context/app-context.ts` 的 `AppContext`：`traceId`、`clientIp`、`userAgent`。注入 `ClsService<AppContext>` 读写。
- HTTP 请求的上下文由 `setupApplication()` 挂载的中间件建立，只覆盖 `/api` 下的请求。它在应用初始化之前用 `app.use()` 挂载，先于请求体解析器与模块注册的中间件执行，请求体无法解析的请求也有上下文。这是 nestjs-cls 文档 [Using a middleware](https://papooch.github.io/nestjs-cls/setting-up-cls-context/using-a-middleware#using-appuse) 中的写法之一；用 `ClsModule.forRoot()` 的 `middleware.mount` 自动挂载时，中间件在请求体解析器之后执行，而且会挂到全部路径上。
- 中间件为 `/api` 下的每个请求生成追踪 id，写进响应头 `X-Trace-Id`、上下文的 `traceId` 与请求日志；不采用客户端传来的同名请求头。追踪 id 是 16 个随机字节的 32 位小写十六进制，与 W3C Trace Context 的 trace-id 格式相同。
- 请求之外（如定时任务）没有上下文，`get()` 返回 `undefined`，`set()` 抛出错误。先用 `ClsService.run()` 建立上下文，再设置追踪 id：

  ```ts
  await this.cls.run(async () => {
    this.cls.set("traceId", generateTraceId());
    await this.runJob();
  });
  ```

### 日志

- 日志是 JSON，每行一条，字段与 Nest 的 `ConsoleLogger` 的 JSON 格式相同：`level`（Nest 的级别名 `verbose`、`debug`、`log`、`warn`、`error`、`fatal`）、`message`、`context`、`pid`、`timestamp`（毫秒时间戳）；传给日志方法的对象参数合并在 `params` 中，错误在 `error` 中。格式不随 `NODE_ENV` 等环境变量变化。
- `setupApplication()` 把 Nest 的日志器换成 nestjs-pino 的 `NativeLogger`，此后 Nest 自己的日志、各处 `new Logger()` 的日志与请求日志都由同一个 pino 实例写到标准输出。在这之前，即创建应用、校验配置期间，日志由 `main.ts` 传入的启动日志器（`json: true` 的 `ConsoleLogger`）输出，字段与级别相同；它把 `error`、`fatal` 级别写到标准错误，其余写到标准输出。启动日志不缓存（不用 `bufferLogs`）：缓存时，启动卡住期间没有任何输出。
- 只输出 `LOG_LEVEL` 及以上的级别，默认 `log`，`debug` 与 `verbose` 的日志不输出；排查问题时可临时调低。`LOG_LEVEL` 不能设为 `fatal`：那样 `error` 级别的日志（包括配置错误）都不输出。
  - `LOG_LEVEL` 用 Nest 的级别名，与输出的 `level` 字段、日志方法名和启动日志器接受的级别相同，不用 pino 的级别名：用 pino 的名字时，设成 `info` 输出的是 `"level":"log"`。
  - pino 的级别由 `LoggerModule.forRootAsync()` 注入 `ConfigService` 取得，Nest 的 `verbose`、`log` 对应 pino 的 `trace`、`info`；`nativeLoggerOptions` 输出时再把这两个写回 `verbose`、`log`。
  - 启动日志器在配置校验之前创建，直接取进程环境变量 `LOG_LEVEL`；值无效时先按 `log` 输出，随后的配置校验报出这个错误。
  - 不沿用 Nest 文档中的 `NEST_LOG_LEVEL`：只写一个级别名时它只启用这一个级别，还接受 `warn,error` 这样的列表，对应不上 pino 的阈值。它也不起作用：pino 不读它，启动日志器的级别在代码中指定。
- 每条日志的顶层带当前上下文的 `traceId` 与 `clientIp`；上下文之外的日志（如启动日志）没有这两个字段。
- `/api` 下的请求结束时记一条请求日志（请求体无法解析的除外，见下文），带请求、响应与响应时间；5xx 与出错的请求记为 `error` 级别，错误在 pino-http 默认的 `err` 中，5xx 时它只是 pino-http 按状态码生成的错误。处理请求时抛出的错误不是 `HttpException` 时，Nest 的 `ExceptionsHandler` 另记一条日志，错误栈在它的 `error` 中，与请求日志的 `traceId` 相同。pino-http 由模块注册，只处理 `/api` 下的请求与两个探针，其他路径不经过它；是否记录在请求进入时按有没有上下文决定，探针没有上下文，不记。
- 客户端在响应结束前断开时，请求日志的消息是 `request aborted`，顶层没有 `traceId` 与 `clientIp`：pino-http 在连接关闭的回调中写这条日志，那里已不在请求的上下文中。追踪 id 仍在 `req.id` 中。
- 请求日志的 `req` 只有 `id`（追踪 id）、`method`、`url` 与 `headers` 中的 `user-agent`，`res` 只有 `statusCode`。其余请求头与响应头都不记，包括 `Authorization`、`Cookie`、`Set-Cookie` 与以后新增的凭据头。`url` 带查询字符串，凭据不要放在查询参数里。要多记字段，改 `src/core/logging/logging.config.ts` 的 `requestLogSerializers`。
- 探针检查失败时，terminus 另记一条 `error` 级别、消息以 `Health Check has failed!` 开头的日志，不带追踪 id。
- 请求体无法解析（如 JSON 无效）的请求没有请求日志：pino-http 由模块注册，在请求体解析器之后执行。这类请求的响应仍带 `X-Trace-Id`。
- 未捕获的异常与未处理的 Promise 拒绝使进程退出前，`main.ts` 监听的 `uncaughtExceptionMonitor` 先记一条 `fatal` 日志：`context` 为 `Process`，`params.origin` 为 `uncaughtException` 或 `unhandledRejection`，`message` 是错误的消息，错误在 `error` 中；抛出的不是 Error 时，`message` 是抛出的值。它只观察，不改变退出行为：之后 Node.js 照常把错误栈以文本写到标准错误，进程以退出码 1 结束，同一个错误因此输出两份。`main.ts` 中的 `await bootstrap()` 失败（如端口被占用）也这样记录，`origin` 为 `unhandledRejection`。监听在 `main.ts` 自己的代码开始执行时注册，它导入的模块在加载时抛出的错误发生在这之前，没有这条日志，只有 Node.js 的文本错误栈。
- `pnpm dev` 把应用的标准输出与标准错误一起交给 pino-pretty，按 `.pino-prettyrc.json` 显示为 `[时间] 级别: [context] message`，其余字段缩进列在下面，`pid` 与请求头不显示；不是 JSON 的行（如 Node.js 的错误栈）原样输出。`pnpm start` 不格式化，日志是原始的 JSON。格式化放在开发脚本的管道里，不按环境给 pino 配置 transport，应用在任何环境下的输出都相同。

### 健康检查与停机

- `GET /livez` 是存活探针，只反映进程本身，不检查数据库等外部依赖：否则依赖出故障时，Kubernetes 会反复重启所有 Pod。
- `GET /readyz` 是就绪探针，依赖的检查放在这里，失败时 Pod 暂时不接收流量。目前与 `/livez` 相同。
- 由 `@nestjs/terminus` 实现，通过时返回 200，失败时与停机前的等待期间返回 503。Kubernetes 只看状态码，配置示例：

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

- `main.ts` 调用 `app.enableShutdownHooks(["SIGTERM", "SIGINT"])`，收到这两个信号时执行 `onModuleDestroy()` 等关闭钩子，其他信号按 Node.js 的默认行为结束进程，不执行关闭钩子。不监听 `SIGSEGV` 等崩溃信号：真实崩溃时调用 JS 监听器不安全，进程可能停止响应而不退出，见 Node.js 文档的 [Signal events](https://nodejs.org/api/process.html#signal-events)。
- 收到 `SIGTERM` 后，Nest 按顺序执行关闭流程，见 NestJS 文档的 [Lifecycle events](https://docs.nestjs.com/fundamentals/lifecycle-events)：
  1. `onModuleDestroy()`；
  2. `beforeApplicationShutdown()`：terminus 在这里等待 5 秒（`src/modules/health/health.module.ts` 的 `SHUTDOWN_DELAY_MS`）。等待期间照常处理请求，响应带 `Connection: close`，发出后关闭所在的连接；两个探针返回 503，响应体的 `status` 为 `shutting_down`；
  3. 关闭 HTTP 服务，等处理中的请求完成；
  4. `onApplicationShutdown()`。

  之后进程以收到的信号结束。收到 `SIGINT` 时不等待，其余步骤相同。请求要用的资源（如数据库连接池）在 `onApplicationShutdown()` 中释放：`onModuleDestroy()` 在等待之前执行，在那里释放时，等待期间的请求会因资源已关闭而失败。

- 等待是为了让各层路由先停止把请求转发到本应用：Kubernetes 把 Pod 从 Service 中摘除与发送 `SIGTERM` 同时进行，不保证摘除先完成，见 Kubernetes 文档的 [Pod Termination Flow](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/#pod-termination-flow)。部署时注意：
  - `terminationGracePeriodSeconds`（默认 30 秒）不少于等待时长与最长请求耗时之和，超过时进程被强制终止，处理中的请求中断。用 `docker stop` 停止时同理，它默认 10 秒后强制终止。
  - 存活探针不必为等待放宽：kubelet 在发送 `SIGTERM` 前停止该 Pod 的存活与启动探测，等待期间 `/livez` 的 503 不会触发重启，见 Kubernetes v1.34.0 源码 [kubelet.go](https://github.com/kubernetes/kubernetes/blob/v1.34.0/pkg/kubelet/kubelet.go) 的 `SyncTerminatingPod`。
- 测试中不开启关闭钩子，用 `app.close()` 收尾，不等待：每个应用都会在进程上注册信号监听，同一进程里的应用多了会触发监听器过多的警告。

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

- 单元测试命名为 `*.test.ts`，放在被测源码旁边；请求测试放在 `test/`，同样命名为 `*.test.ts`。`pnpm test` 一次运行两者。
- 请求测试就是 Nest 文档所说的端到端测试，不用其中的 `.e2e-spec` 后缀：typescript-starter 用这个后缀把端到端测试分开运行，另有只收集 `*.e2e-spec.ts` 的 `vitest.config.e2e.ts` 与 `test:e2e` 脚本；这里两类测试一起运行，用 `test/` 目录区分。Vitest 默认也不收集 `*.e2e-spec.ts`。
- 请求测试用 `test/helpers/test-app.ts` 的 `createAppTest()` 创建 `test`，它按选项中的 `environment`（默认为空，不读 `process.env`，与 `main.ts` 同样经 `validateEnv()` 校验）创建应用，`controllers` 中只供测试的控制器一同注册，提供 `app` 与 `logs` 两个夹具。应用与 `main.ts` 走同一套设置，只是不监听端口，用 `app.inject()` 发请求；日志写进 `logs.lines`，每条解析为一个对象，`logs.requestUrls` 列出其中请求日志的 `req.url`：

  ```ts
  const test = createAppTest();

  test("请求 /api/missing 记录请求日志", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/api/missing" });
    const traceId = response.headers["x-trace-id"];
    expect(logs.lines.find((line) => line.traceId === traceId)).toMatchObject({
      res: { statusCode: 404 },
    });
  });
  ```

- 每个测试文件只调用一次 `createAppTest()`，文件中的用例共用一个应用，全部结束后关闭；应用初始化失败时也会关闭。nestjs-pino 在模块级只保留一个 pino-http 实例，同一进程里的第二个应用仍把请求日志写进第一个应用的 `logs`；靠 Vitest 默认的按文件隔离，不同文件的应用才不会串用，所以不要设置 `isolate: false`。
- NestJS 的 `CapturingLogger` 收不到 pino 写出的日志，断言日志用 `logs`。只用 `logs` 的用例也要取 `app` 夹具（如 `{ app: _app, logs }`）：应用初始化之后，`new Logger()` 的日志才写进 `logs`。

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
- `skipLibCheck` 保持为 `true`，与 NestJS 官方的 typescript-starter 相同：不检查依赖自带的声明文件，依赖声明中的类型错误不会挡住本项目的类型检查。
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

### 被装饰成员的类型为负 BigInt 字面量时转换器崩溃

- **跟踪：** [oxc-project/oxc#30325](https://github.com/oxc-project/oxc/issues/30325)（OPEN；修复 [oxc-project/oxc#30329](https://github.com/oxc-project/oxc/pull/30329) 尚未合并）。
- **影响：** 开启 `experimentalDecorators` 与 `emitDecoratorMetadata` 时，被装饰成员的类型为负 BigInt 字面量（如 `-1n`）会使 Vite+ 1.8.0 内置的 Oxc 转换器崩溃，`vpx` 与 `vp pack` 都失败。`1n`、`-1` 不受影响。
- **处置：** 被装饰的成员不使用负 BigInt 字面量类型。
- **复查：** 升级 vite-plus 时，看内置的 Oxc 是否包含这个修复。

### 安装时提示 `yuku-core`、`yuku-parser` 已弃用

- **影响：** Vite+ 内核 `@voidzero-dev/vite-plus-core` 8.3.8001 依赖这两个包。它们因上游合并为 `yuku` 包而标记弃用，`pnpm install` 因此打印 `2 deprecated subdependencies found`。弃用说明称现有安装可以继续使用，但不再修复。
- **处置：** 无需处理，不覆盖它们的版本。
- **复查：** 升级 vite-plus 时。
