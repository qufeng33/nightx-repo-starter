# NestJS 项目

由 `@nightx/create` 的 nest 模板生成：单包 NestJS 项目，带配置校验、请求上下文、结构化日志、健康检查、PostgreSQL 数据库（Drizzle ORM）与密码登录，工具链统一使用 Vite+。

## 环境要求

需要 pnpm 12 或更高版本。`package.json` 的 `devEngines` 固定 pnpm 与 Node.js 的版本：

- `devEngines.packageManager`：运行的 pnpm 版本与声明不符时，pnpm 下载并改用声明的版本。更早的 pnpm 不能可靠地切换：pnpm 10 及更早的版本不会切换，而是用自身版本安装；pnpm 11 的部分版本切换时会改写锁文件，或装出无法运行的 pnpm 12。
- `devEngines.runtime`：`pnpm install` 下载声明版本的 Node.js，并在锁文件中记录确切版本和各平台安装包的校验值。经 pnpm 运行的脚本都使用这份 Node.js。终端里直接执行的 `node` 是用 pnpm 全局安装的 Node.js 时，pnpm 的全局命令按 `devEngines.runtime` 同样切换到这个版本（由 pnpm 的 `globalShims` 设置控制，默认开启）；mise、系统包管理器等其他方式安装的 `node` 不受影响。

`vp`（Vite+）是项目本地依赖，不需要全局安装。

应用运行时要连接 PostgreSQL 15 或更高版本，见[数据库](#数据库)：测试在 15 上运行，社区对 14 的维护已于 2026-11-12 结束。`pnpm test` 中的请求测试用 Docker 启动 PostgreSQL，见[测试](#测试)。

不要在 pnpm 的全局配置中设置 `runtimeOnFail`。它优先于 `devEngines.runtime.onFail`：设为 `error` 或 `ignore` 时，pnpm 不再下载 Node.js，改用本机已有的版本：普通安装会删除锁文件中的 Node.js 记录，锁文件因此在不同机器之间来回改动；冻结安装（CI 中默认如此）则因锁文件与配置不符而失败。

## 快速开始

```bash
pnpm install         # 安装依赖；首次安装时下载声明版本的 Node.js
cp .env.example .env # 把 DATABASE_* 改成本地 PostgreSQL 的连接信息，JWT_SECRET 填 openssl rand -base64 32 的输出
pnpm dev             # 先执行尚未执行的迁移，再启动开发服务，默认端口 3000
```

| 命令               | 作用                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`         | 先运行 `pnpm db:migrate`，再用 `vpx --watch` 直接运行 TypeScript 源码，应用的日志经 pino-pretty 格式化；改动后以 `SIGINT` 重启，不经过停机前的等待；不做类型检查 |
| `pnpm check`       | 格式、lint 与类型检查                                                                                                                                            |
| `pnpm test`        | 运行单元测试与请求测试；请求测试需要 Docker                                                                                                                      |
| `pnpm build`       | 用 `vp pack` 打包成应用入口 `dist/main.mjs` 与命令入口 `dist/cli.mjs`，依赖保持外部引用，附源码映射                                                              |
| `pnpm start`       | 运行应用的构建产物；开启源码映射，错误栈中的位置指向 `src/` 下的源码。不执行迁移，数据库有尚未执行的迁移时启动失败                                               |
| `pnpm db:generate` | 按 `src/database/schema/` 中的表生成迁移文件，写入 `drizzle/`                                                                                                    |
| `pnpm db:migrate`  | 从源码运行 `migrate` 命令，执行尚未执行的迁移，不必先构建，见[数据库](#数据库)                                                                                   |
| `pnpm cli <命令>`  | 运行 `dist/cli.mjs` 中的命令，如 `pnpm cli migrate`，要先构建，见[命令](#命令)                                                                                   |

## 目录结构

```
package.json            脚本；devEngines 固定 pnpm 与 Node.js 的版本
pnpm-workspace.yaml     Vite+ 工具链版本（catalog）、依赖覆盖与依赖的安装脚本、skill 的设置
tsconfig.json           TypeScript 编译选项
vite.config.ts          格式化、lint、测试与打包配置
drizzle.config.ts       drizzle-kit 的配置，只供 pnpm db:generate 使用
.env.example            环境变量示例
.pino-prettyrc.json     pnpm dev 格式化日志的设置
drizzle/                迁移文件
src/
  main.ts               应用入口：创建、设置并启动应用
  cli.ts                命令入口：注册 commands/ 中的命令
  app.module.ts         根模块
  app.setup.ts          main.ts 与测试共用的应用设置
  commands/             命令行的命令，见「命令」
  core/                 横切的基础设施
    config/             环境变量的校验
    context/            请求上下文与追踪 id
    http/               HTTP 请求与响应的统一处理
    logging/            日志
    validation/         zod 的全局设置
  database/             连接、迁移、各表共用的列与数据库的健康检查
    schema/             表结构，每张表一个文件
  modules/              功能模块
    auth/               令牌的签发、刷新与吊销，刷新令牌存储、修改密码与初始管理员
    health/             健康检查
    users/              用户的读写
test/                   请求测试
  factories/            创建测试数据的函数
  helpers/              创建测试应用、创建与清理测试数据库、收集日志、模拟网络中断的 TCP 代理、登录、测试用的密码哈希器
```

- 依赖方向是 `src/modules` → `src/database` → `src/core`：`src/core` 不能导入 `src/database` 与 `src/modules`，`src/database` 不能导入 `src/modules`，lint 报错拦截。
- `test/` 导入 `src/`，`src/` 中的文件（包括单元测试）不能导入 `test/`，lint 报错拦截：应用代码导入测试代码时，打包把它打进 `dist/`，测试专用的设置（如降低了成本的密码哈希器）用在生产中；这段测试代码只导入生产依赖时，类型检查与打包都不报错。
- `src/core` 按用途分子目录，不按构件类型分出 `filters/`、`interceptors/` 这样的目录：全局的构件放进它所属用途的目录，如全局异常过滤器在 `http/`，请求上下文的中间件在 `context/`，构件类型由文件名的后缀表明。按类型分会拆开同一用途的代码，如自写的全局校验管道与 `validation/` 中的 zod 设置。只有一个功能模块用的守卫、拦截器等放在该模块的目录中。
- 功能模块中分控制器、服务与仓库三层：
  - 控制器只处理 HTTP：取参数、选状态码与响应的结构，经服务访问数据，不注入数据库与仓库。Nest 文档 Authentication 的 `MeController` 直接注入 `UsersRepository`，在控制器中检查邮箱是否已被使用；这里这类规则写在服务中，业务规则与事务只在服务一层，加规则或事务时控制器不必改动。
  - 服务放业务规则，事务在服务中开启，见[数据库](#数据库)的「事务的写法」。
  - SQL 只写在仓库与认证库要求的存储中，如 `UsersRepository`、`AuthStore`。仓库是注入数据库的普通 provider，同 Nest 文档 Drizzle 的「Custom repositories」。
  - 模块之间经服务调用：模块只导出服务，仓库只在本模块中使用。其他模块要用的数据操作也由服务提供，只是转发仓库的方法时同样写在服务中，如 `UsersService`。Nest 文档 Authentication 的 `UsersModule` 导出 `UsersRepository`，由 auth 模块直接调用；这里不导出，模块改动查询或加业务规则时，调用它的模块不受影响。其他模块注入没有导出的仓库时，应用启动报错「Nest can't resolve dependencies」。
  - 三层中同一操作用同一个方法名，照 `nest g resource` 生成的控制器与服务：`create`、`findAll`、`findOne(id)`、`update(id, …)`、`remove(id)`。按主键之外的唯一字段查找写 `findOneBy<字段>`、`existsBy<字段>`，如 `existsByUsername`；只取或只改部分列的写明是哪部分，如 `findCredentials(id)`、`findCredentialsByUsername`、`updatePasswordHash`；其他操作用业务上的名称，如 `changePassword`。Nest 文档 Authentication 的 `UsersRepository` 写 `findById(id)`、`findCredentials(email)`；这里主键都不写进名称，与 `findOne(id)` 一致。
  - 列表按是否分页分开命名：分页的写 `findMany(query)`；不分页、返回全部符合条件的行写 `findAll`，可以带查询参数或条件，如 `findAll(query)`、`findAll(where)`，只用于结果行数有上限的查询。`nest g resource` 与 Nest 文档 Controllers 一节都只用 `findAll`，分页的列表也写作 `findAll(@Query() query)`；这里分开命名，看名称就知道结果是否分页，评审时容易发现没有分页的查询。`findMany` 取自 Drizzle 关系查询与 Prisma 的方法名。
- 导入上级目录中的文件写 `#/` 或 `#test/` 开头的路径，如 `#/database/database.health.ts`、`#test/helpers/password-hasher.ts`；同一目录及其子目录中的文件写 `./`。`package.json` 的 `imports` 把 `#/*` 映射到 `./src/*`、`#test/*` 映射到 `./test/*`，这是 Node.js 的子路径导入，运行、类型检查、测试、打包与 drizzle-kit 都按它解析，不必另配 tsconfig 的 `paths` 与各工具的别名。路径不随导入它的文件的位置变化，依赖方向的检查只需匹配这两种开头的路径。写 `../` 时 oxlint 的 `import/no-relative-parent-imports` 报错。
- 文件名照 Nest 的写法：Nest 的构件写成 `<名称>.<类型>.ts`，如 `health.module.ts`、`health.controller.ts`、`context.middleware.ts`；注册 Nest 模块的选项工厂与它所用的选项写成 `<名称>.config.ts`，如 `logging.config.ts` 中交给 `LoggerModule.forRootAsync()` 的 `createLoggerOptions()`、`auth.config.ts` 中命令也用的 `passwordHasherOptions`；`ConfigModule` 的选项 `processEnvConfig` 与环境变量的校验同在 `env.validation.ts`，`NodeAdapter` 的选项在 `app.setup.ts`；请求与响应的 zod 结构写在 `<模块名>.schemas.ts`，同 Nest 文档 Authentication 中的 `auth.schemas.ts`，表的基础结构写在表所在的文件；Nest 文档 Serialization 把响应的结构单独写在 `user-response.schema.ts`，这里一个模块的结构放在同一个文件中。`env.validation.ts` 取自 Nest 的配置文档，`app.setup.ts` 与 `app.module.ts` 并列。其他文件只用名称，如 `app-context.ts`、`zod-locale.ts`。`.interface.ts` 只放类型，`app-context.ts` 还有生成追踪 id 的函数，所以不用这个后缀。
- 项目使用 ESM（`"type": "module"`）。

## 环境变量

| 变量                  | 默认值    | 说明                                                                                                                                                                                       |
| --------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`                | `3000`    | 监听的端口，0 到 65535 的十进制整数；0 表示由系统分配。监听所有网卡                                                                                                                        |
| `LOG_LEVEL`           | `log`     | 输出这一级及以上的日志。取值是 Nest 的级别名，由低到高为 `verbose`、`debug`、`log`、`warn`、`error`，见[日志](#日志)                                                                       |
| `DATABASE_HOST`       | 必填      | PostgreSQL 的主机名或地址                                                                                                                                                                  |
| `DATABASE_PORT`       | `5432`    | PostgreSQL 的端口，1 到 65535 的十进制整数                                                                                                                                                 |
| `DATABASE_USER`       | 必填      | 数据库账号。应用只需读写数据，`migrate` 命令要能改动结构，两者可以用不同的账号，见[数据库](#数据库)                                                                                        |
| `DATABASE_PASSWORD`   | 必填      | 数据库账号的密码                                                                                                                                                                           |
| `DATABASE_NAME`       | 必填      | 数据库名                                                                                                                                                                                   |
| `DATABASE_SSL`        | `disable` | 取值同 libpq 的 `sslmode`：`disable` 不加密；`require` 加密但不校验证书；`verify-ca` 校验证书链；`verify-full` 还校验证书中的主机名与连接的主机是否相符。校验用的根证书见[数据库](#数据库) |
| `JWT_SECRET`          | 必填      | 签名访问令牌的 HS256 密钥，至少 32 字节，用 `openssl rand -base64 32` 生成；应用与启动应用的命令读取，`migrate` 命令不读，见[登录与令牌](#登录与令牌)                                      |
| `ADMIN_PASSWORD_HASH` | 不设置    | 初始管理员 `admin` 的密码哈希，用 `pnpm cli hash-password` 生成。没有管理员时必须设置，只在创建它时读取，见[登录与令牌](#登录与令牌)                                                       |

- 启动时由 `@nestjs/config` 的 `ConfigModule` 读取进程的环境变量，用 `src/core/config/env.validation.ts` 的 `envSchema`（zod）校验。值无效时进程退出，错误信息逐行列出变量名与原因，不含变量的值：

  ```
  环境变量无效：
  PORT: 无效字符串：必须满足正则表达式 /^\d+$/
  ```

  未设置的必填变量报「未设置」，值为空字符串的变量一律报「不能为空」，所以不用的可选变量删掉或注释掉这一行，不要留空。这时 pino 尚未接管日志，错误由启动日志器记成一条 JSON 日志，写到标准错误，见[日志](#日志)。

- 校验写成 `ConfigModule` 的 `validate` 函数（`validateEnv()`），不用 `validationSchema`：后者也接受 zod 的 schema，但错误信息的前缀固定为英文 `Config validation error: `，也不能只对环境变量使用「未设置」「不能为空」这两条消息。

- `pnpm dev`、`pnpm start`、`pnpm cli` 与 `pnpm db:migrate` 读取项目根目录的 `.env`，可由 `.env.example` 复制得到；环境中已设置的变量优先。直接运行 `node dist/main.mjs`、`node dist/cli.mjs` 时不读取 `.env`，`ConfigModule` 自己也不读（`ignoreEnvFile`）。`.env` 由 Node.js 解析，规则与 dotenv 有差异：不支持 `KEY: value` 写法，引号内不支持转义的引号。找不到 `.env` 时，Node.js 向标准错误写一行文本 `.env not found. Continuing without it.`，它不是应用的日志。
- 新加变量时，在 `envSchema` 中加一项；连接数据库的变量加在 `databaseEnvSchema` 中，`migrate` 命令与测试连接数据库时只校验这一组。字符串变量写 `.min(1)` 或更严格的规则（如 `z.url()`、`z.enum()`），否则空字符串被当作合法值，`env.validation.test.ts` 会因此失败。自定义的错误消息不要写入变量的值：`validateEnv()` 原样输出消息，值可能是密钥。
- 读取配置时注入 `ConfigService<EnvironmentVariables, true>`，用 `get("PORT", { infer: true })` 取值，所在模块导入 `ConfigModule`；不直接读 `process.env`。例外只在入口与不创建 Nest 应用的命令：`main.ts` 与 `cli.ts` 的日志器在配置校验之前创建，直接取 `LOG_LEVEL`，见[日志](#日志)；`migrate` 命令不创建 Nest 应用，直接用 `validateDatabaseEnv()` 校验 `process.env` 中连接数据库的变量，不要求应用的其他变量（如 `JWT_SECRET`），见[命令](#命令)。泛型写在注入处：不写时 `get()` 接受任意键、返回 `any`；写成类型别名再注入时，别名只能用 `import type` 导入，启动时报找不到依赖，见[依赖注入](#依赖注入)。
- 不用 `@nestjs/config` 的 `registerAs()` 定义分组的配置：它的工厂不接收参数，只能直接读 `process.env`，读到的是未经 `envSchema` 转换的字符串；请求测试中应用的配置不在 `process.env` 中，它也读不到，见[测试](#测试)。

## 后端约定

### 应用的组装

- `AppModule` 的 `@Module()` 列出全部模块，写法同 NestJS 官方的模板。配置是例外：`AppModule.forRoot(options)` 由调用方传入 `ConfigModule.forRoot()` 的选项。应用与命令传入 `processEnvConfig`，读取并校验进程的环境变量；测试经 `load` 传入各文件的配置，并设置 `skipProcessEnv`，配置不取自也不写入 `process.env`。`ConfigModule.forRoot()` 在调用时就读取、校验 `process.env`，并把默认值写回 `process.env`，写在 `@Module()` 里时导入根模块就会执行，测试无法按文件换配置。
- 只能写在应用实例上、模块里注册不了的设置，都放在 `app.setup.ts`：NodeAdapter 的选项与 `setupApplication()`。测试调用同一组函数，与生产走同一套接线；这类设置写在 `main.ts` 里，测试就测不到。
- zod 的校验消息用中文：`src/core/validation/zod-locale.ts` 调用 `z.config(z.locales.zhCN())`，这是整个进程的全局设置。`main.ts` 与 `cli.ts` 最先导入它，测试由 `vite.config.ts` 的 `test.setupFiles` 导入；新加的入口也要最先导入它。
- 全局的守卫、管道、拦截器与过滤器都在 `app.module.ts` 的 `providers` 中用 `APP_GUARD`、`APP_PIPE`、`APP_INTERCEPTOR`、`APP_FILTER` 注册，不写在其他模块里，也不用 `app.useGlobal*()`：
  - 注册在 `AppModule` 中的，测试导入 `AppModule` 时自动带上。
  - 同一类的全局增强器按在 `providers` 中的先后启用：守卫与管道按先后执行，写在前面的拦截器在外层；过滤器反过来，后写的先匹配，异常只交给第一个匹配的过滤器。写在其他模块里时，先后还取决于 Nest 扫描模块的顺序，从代码上看不出来。
  - 全局守卫依次是认证库的 `AuthenticationGuard` 与 `PasswordChangeGuard`，后者读取前者设置的当前用户，见[登录与令牌](#登录与令牌)。认证库默认在它自己的模块中注册全局守卫，这里以 `globalGuard: false` 导入 `AuthenticationModule`，守卫在 `AppModule` 中注册，先后由数组决定。
  - 全局增强器用默认的单例作用域，请求中的数据从 `ClsService` 读取。设了请求作用域或瞬态的全局增强器排在全部单例之后（过滤器则先于全部单例匹配），不受 `providers` 中先后的约束，这样的全局过滤器还不处理控制器之外抛出的异常，如中间件、未知路由与请求体解析中的异常；没设作用域却依赖了 `REQUEST` 等请求作用域的提供者时，应用启动报错。
  - HTTP 异常的处理都写进 `AllExceptionsFilter`（`src/core/http/all-exceptions.filter.ts`），不另加捕获 `HttpException` 或全部异常的全局过滤器：另加的会先于它匹配，在 pino-http 之前被拒绝的请求就没有那条日志，见[日志](#日志)。

### 路由

- 业务路由都在 `/api` 下：`setupApplication()` 设置全局前缀，控制器的路径不写前缀，如 `@Controller("users")` 的路由是 `/api/users`。
- 每个路由默认要求登录，不需要的标注 `@Public()`，见[登录与令牌](#登录与令牌)。
- 两个探针 `/livez`、`/readyz` 不带前缀，没有追踪 id，也不记请求日志，见[健康检查与停机](#健康检查与停机)。
- `/api` 与探针以外的路径返回 404，同样没有追踪 id 与请求日志。

### 请求校验

- 请求体、查询参数与路径参数用 zod 的结构校验，写法同 NestJS 文档的 [Schema-based validation](https://docs.nestjs.com/application/validation#schema-based-validation)：结构经参数装饰器的 `schema` 选项传入，如 `@Body({ schema: signInSchema }) body: SignInDto`，参数的类型用 `z.infer` 从同一个结构推断。结构手写，不从表派生，见[数据库](#数据库)中接口的结构与表的关系。
- 装饰器只记下结构，校验由 `AppModule` 注册的全局管道 `StandardSchemaValidationPipe` 执行。没有 `schema` 的参数原样传入；用 `createParamDecorator()` 写的自定义装饰器即使带 `schema` 也不校验。
- 处理器收到的是结构的输出，默认值、转换与强制转换都已生效。查询参数与路径参数的值通常是字符串，数字用 `z.coerce.number()` 转换；同名的查询参数出现多次时取到数组，通配的路径参数（如 `*path`）也是数组。`z.object()` 去掉未声明的属性，`z.strictObject()` 拒绝它们。
- 不符合结构时返回 400，响应体的 `message` 是消息数组。出错的是某个属性时，消息以它的路径开头，如 `"username: 无效输入：期望 string，实际接收 undefined"`；出错的是整个值时没有路径，如请求体不是对象。zod 的消息用中文，见「应用的组装」中 zod 的全局设置。请求体无法解析时（如 JSON 语法错误）同样返回 400，`message` 是字符串。
- 接口的结构之间用 zod 的方法派生，同 NestJS 文档 Validation 的「Deriving schemas」：如修改的结构由新建的结构 `.partial()` 得到，只取部分字段用 `.pick()`，补充字段用 `.extend()`。
- 结构用 zod 定义。接受任意结构的通用代码（如 `@ResponseSchema()`）按 [Standard Schema](https://standardschema.dev/) 的接口写，同 Nest 的 `StandardSchemaValidationPipe` 与 `StandardSchemaSerializerInterceptor`：类型 `StandardSchemaV1` 及其 `InferInput`、`InferOutput` 从 `@standard-schema/spec` 导入，不用 zod 的类型。这个包只有类型，是开发依赖，只用 `import type` 导入，同 Standard Schema 文档 FAQ 的说法：「you can include `@standard-schema/spec` as a dev dependency and consume it exclusively with `import type`」。

### 响应的字段

- 仓库、服务与控制器之间传递同一个对象，如 `User`，不另写响应的类型与转换函数。返回给客户端的字段由手写的 zod 结构决定，处理方法用 `@ResponseSchema(结构)` 标注，如 `@ResponseSchema(userResponseSchema)`。
- `@ResponseSchema()`（`src/core/http/response-schema.decorator.ts`）做两件事：
  - 运行时同 NestJS 文档 [Schema-based serialization](https://docs.nestjs.com/application/serialization#schema-based-serialization) 中的 `@SerializeOptions({ schema })`：记下结构，由 `AppModule` 注册的全局拦截器 `StandardSchemaSerializerInterceptor` 按它裁剪响应。
  - 编译时检查处理方法的返回类型能否赋给结构的输入类型，返回数组时检查每个元素，不能时在装饰器处报错 TS1241「Unable to resolve signature of method decorator when called as an expression」，报错的最后几行指出不兼容的属性。如表的某一列改为可为空，返回这一列的处理方法编译失败，接口是否随之改变由人决定。传入数组的结构（如 `z.array(userResponseSchema)`）时，在参数处报错：拦截器把结构分别用于每个元素，数组的结构在运行时校验失败。

  Nest 文档直接用 `@SerializeOptions()`，结构与处理方法的返回值之间没有类型关联，不一致要到运行时才以 500 暴露，所以这里包一层。

- 结构是返回字段的白名单：`z.object()` 去掉未声明的属性，`User` 新加的列要在结构中声明才会返回。
- 没有标注的处理方法原样返回，返回业务数据的处理方法都要标注；探针返回 terminus 的检查结果，字段由 terminus 决定，不标注。`null`、`undefined`、字符串等原始值与 `StreamableFile` 原样返回。处理方法返回数组时，结构分别用于每个元素，传入单个元素的结构。
- 返回值不符合结构时（缺少属性、类型不对）是服务端的错误：拦截器抛出列出 zod 消息的错误，客户端收到 500，错误记在 `ExceptionsHandler` 的日志中，见[日志](#日志)。

### HTTP 适配器

- 使用 `@nestjs/platform-node` 的 NodeAdapter，不装 Express 与 Fastify。测试中创建应用也要传入 NodeAdapter，不传时会创建 Express 应用，而项目未安装 `@nestjs/platform-express`；`test/helpers` 已经这样做。
- 与 Express 的行为差异：路由按匹配精确度排序，路径区分大小写，路由处理器返回的字符串以 `text/plain` 发送，带 `__proto__` 键的 JSON 请求体会被拒绝。完整列表见 NestJS 文档的 [Node adapter](https://docs.nestjs.com/http/performance#node-adapter)。
- NodeAdapter 以 `trustProxy: true` 创建（`app.setup.ts` 的 `nodeAdapterOptions`），信任所有来源的转发头：客户端地址 `req.ip` 取 `X-Forwarded-For` 中最左边的地址，没有该请求头时为连接的对端地址；`req.protocol`、`req.secure`、`req.hostname` 同样取自 `X-Forwarded-Proto`、`X-Forwarded-Host` 的第一个值。这些值是否真实由部署链路保证，部署时要满足：
  - 直接接收客户端连接的最外层代理用连接地址覆盖 `X-Forwarded-For`，其后的代理追加而不覆盖。nginx 写 `proxy_set_header X-Forwarded-For $remote_addr;`；写成 `$proxy_add_x_forwarded_for` 时保留客户端发来的值，最左边的地址由客户端决定。
  - 最外层代理也用自己的值覆盖 `X-Forwarded-Proto` 与 `X-Forwarded-Host`，其后的代理原样转发。nginx 写 `proxy_set_header X-Forwarded-Proto $scheme;` 与 `proxy_set_header X-Forwarded-Host $host;`；不写时 nginx 原样转发客户端发来的这两个请求头，协议与主机名由客户端决定。模板本身只用 `req.ip`（日志的 `clientIp`），不读协议与主机名；按它们判断 HTTPS 或生成地址的代码依赖这一条。
  - 应用的端口只经这条链路访问。能直接访问端口的客户端可以伪造这些请求头，日志中的 `clientIp` 与按它做的判断都不可信。
  - 满足不了时，把 `nodeAdapterOptions` 的 `trustProxy` 改为各层代理的地址或网段，写法见 NestJS 文档的 [Node adapter options](https://docs.nestjs.com/http/performance#node-adapter-options)。

### 请求上下文与追踪 id

- 每个入口有一份上下文，由 nestjs-cls 保存。追踪 id 是 nestjs-cls 的请求 id，保存在 `CLS_ID` 下，用 `ClsService.getId()` 读取；其余字段的类型是 `src/core/context/app-context.ts` 的 `AppContext`：`clientIp`、`userAgent`。注入 `ClsService<AppContext>` 读写。
- HTTP 请求的上下文由 `setupApplication()` 挂载的中间件建立，只覆盖 `/api` 下的请求。它在应用初始化之前用 `app.use()` 挂载，先于请求体解析器与模块注册的中间件执行，请求体无法解析的请求也有上下文。这是 nestjs-cls 文档 [Using a middleware](https://papooch.github.io/nestjs-cls/setting-up-cls-context/using-a-middleware#using-appuse) 中的写法之一。用 `ClsModule.forRoot()` 的 `middleware.mount` 自动挂载时，中间件在请求体解析器之后执行，请求体无法解析的请求没有上下文；它与 pino-http 谁先执行还取决于 `imports` 中两个模块的先后，pino-http 在前时不记请求日志。
- 中间件按 nestjs-cls 文档的 [Request ID](https://papooch.github.io/nestjs-cls/features-and-use-cases/request-id) 一节开启 `generateId`，为 `/api` 下的每个请求生成追踪 id，写进响应头 `X-Trace-Id` 与请求日志；不采用客户端传来的同名请求头。
- 追踪 id 由 `generateTraceId()` 生成：uuid 库的 UUID v7，36 位，带连字符。同一进程中按生成顺序递增，同一毫秒内也是，uuid 在同一毫秒内递增计数器；Node.js 的 `crypto.randomUUIDv7()` 在同一毫秒内的顺序是随机的，所以不用它。不同进程生成的追踪 id 只按毫秒时间有序。
  - 交给 `idGenerator` 的是 `generateTraceId`，不要直接写 uuid 的 `v7`：nestjs-cls 调用 `idGenerator` 时传入请求或方法参数，`v7` 收到参数就不用计数器，同一毫秒内的顺序变成随机的。
- 请求之外（如定时任务）没有上下文，`get()` 与 `getId()` 返回 `undefined`，`set()` 抛出错误。用 nestjs-cls 的 `@UseCls()` 装饰入口方法，每次调用都建立新的上下文并生成追踪 id，见文档 [Using a Decorator](https://papooch.github.io/nestjs-cls/setting-up-cls-context/using-a-decorator)。被装饰的方法要返回 `Promise`；方法有参数时，按文档写出参数类型，如 `@UseCls<[string]>(…)`。

  ```ts
  @UseCls({ generateId: true, idGenerator: generateTraceId })
  async runJob(): Promise<void> {
    // 这里的日志带追踪 id。
  }
  ```

### 日志

- 日志是 JSON，每行一条，字段与 Nest 的 `ConsoleLogger` 的 JSON 格式相同：`level`（Nest 的级别名 `verbose`、`debug`、`log`、`warn`、`error`、`fatal`）、`message`、`context`、`pid`、`timestamp`（毫秒时间戳）；传给日志方法的对象参数合并在 `params` 中，错误在 `error` 中。格式不随 `NODE_ENV` 等环境变量变化。
- `setupApplication()` 把 Nest 的日志器换成 nestjs-pino 的 `NativeLogger`，此后 Nest 自己的日志、各处 `new Logger()` 的日志与请求日志都由同一个 pino 实例写到标准输出。在这之前，即创建应用、校验配置期间，日志由 `main.ts` 传入的启动日志器（`json: true` 的 `ConsoleLogger`）输出，字段与级别相同；它把 `error`、`fatal` 级别写到标准错误，其余写到标准输出。启动日志不缓存（不用 `bufferLogs`）：缓存时，启动卡住期间没有任何输出。
- 命令入口 `cli.ts` 的日志器（`createCommandLogger()`）字段与级别同启动日志器，但各级都写到标准错误，标准输出只留给命令的结果，见[命令](#命令)。
- 代码中写日志用 Nest 的 `Logger`，如 `private readonly logger = new Logger(InitialAdminService.name)`，不注入 nestjs-pino 的日志器，lint 禁止导入 `PinoLogger`、`InjectPinoLogger` 与同名的 `Logger`；`NativeLogger` 只在 `setupApplication()` 中交给 `app.useLogger()`。nestjs-pino 的文档写明「Usage of the standard logger is recommended and idiomatic for NestJS.」；命令中 Nest 的日志器写到标准错误，nestjs-pino 的日志器却经 pino 写到标准输出，日志与命令的结果混在一起。
- 只输出 `LOG_LEVEL` 及以上的级别，默认 `log`，`debug` 与 `verbose` 的日志不输出；排查问题时可临时调低。`LOG_LEVEL` 不能设为 `fatal`：那样 `error` 级别的日志（包括配置错误）都不输出。
  - `LOG_LEVEL` 用 Nest 的级别名，与输出的 `level` 字段、日志方法名和启动日志器接受的级别相同，不用 pino 的级别名：用 pino 的名字时，设成 `info` 输出的是 `"level":"log"`。
  - pino 的级别由 `LoggerModule.forRootAsync()` 注入 `ConfigService` 取得，Nest 的 `verbose`、`log` 对应 pino 的 `trace`、`info`；`nativeLoggerOptions` 输出时再把这两个写回 `verbose`、`log`。
  - 启动日志器在配置校验之前创建，直接取进程环境变量 `LOG_LEVEL`；值无效时先按 `log` 输出，随后的配置校验报出这个错误。
  - 不沿用 Nest 文档中的 `NEST_LOG_LEVEL`：只写一个级别名时它只启用这一个级别，还接受 `warn,error` 这样的列表，对应不上 pino 的阈值。它也不起作用：pino 不读它，启动日志器的级别在代码中指定。
- 每条日志的顶层带当前上下文的追踪 id（字段 `traceId`）与 `clientIp`；上下文之外的日志（如启动日志）没有这两个字段。
- `/api` 下的请求结束时记一条请求日志（在 pino-http 之前被拒绝的除外，见下文），带请求、响应与响应时间；5xx 与出错的请求记为 `error` 级别，错误在 pino-http 默认的 `err` 中，5xx 时它只是 pino-http 按状态码生成的错误。处理请求时抛出的错误不是 `HttpException` 时，Nest 内置的异常过滤器另记一条 `context` 为 `ExceptionsHandler` 的日志，错误栈在它的 `error` 中，与请求日志的 `traceId` 相同。pino-http 由模块注册，只处理 `/api` 下的请求与两个探针，其他路径不经过它；是否记录在请求进入时按有没有上下文决定，探针没有上下文，不记。
- 客户端在响应结束前断开时，请求日志的消息是 `request aborted`，顶层没有 `traceId` 与 `clientIp`：pino-http 在连接关闭的回调中写这条日志，那里已不在请求的上下文中。追踪 id 仍在 `req.id` 中。
- 请求日志的 `req` 只有 `id`（追踪 id）、`method`、`url` 与 `headers` 中的 `user-agent`，`res` 只有 `statusCode`。处理请求期间写的其他日志（如 controller 中 `Logger` 的日志）也带同样的 `req`。其余请求头与响应头都不记，包括 `Authorization`、`Cookie`、`Set-Cookie` 与以后新增的凭据头。`url` 带查询字符串，凭据不要放在查询参数里。要多记字段，改 `src/core/logging/logging.config.ts` 的 `requestLogSerializers`。
- 探针检查失败时，terminus 另记一条 `error` 级别、消息以 `Health Check has failed!` 开头的日志，不带追踪 id。
- 在 pino-http 之前被拒绝的请求没有请求日志，如被请求体解析器拒绝（JSON 无效、过大、字符集不支持等）：pino-http 由模块注册，在 `setupApplication()` 挂载的中间件与请求体解析器之后执行。这类请求的响应仍带 `X-Trace-Id`；拒绝它的是 `HttpException` 时，全局异常过滤器 `AllExceptionsFilter`（`src/core/http/all-exceptions.filter.ts`）记一条日志，级别为 `log`：`context` 为 `AllExceptionsFilter`，`message` 为 `请求在处理前被拒绝`，`params` 中有 `method`、`url`（带查询字符串）、`statusCode`，错误带 `type` 时还有 `type`（如请求体解析器的 `entity.parse.failed`、`entity.too.large`），顶层有 `traceId` 与 `clientIp`。它没有 `req` 与响应时间，也不记错误消息与请求体：解析失败的消息可能含请求体的开头。客户端在发送请求体的中途断开时也记这一条，`type` 为 `request.aborted`、`statusCode` 为 400，但客户端收不到响应。其他错误由 `ExceptionsHandler` 记录，见上文。`/api` 以外的路径与探针同请求日志一样不记。
- 未捕获的异常与未处理的 Promise 拒绝使进程退出前，`main.ts` 与 `cli.ts` 用 `logUncaughtErrors()` 监听的 `uncaughtExceptionMonitor` 先记一条 `fatal` 日志：`context` 为 `Process`，`params.origin` 为 `uncaughtException` 或 `unhandledRejection`，`message` 是错误的消息，错误在 `error` 中；抛出的不是 Error 时，`message` 是抛出的值。它只观察，不改变退出行为：之后 Node.js 照常把错误栈以文本写到标准错误，以退出码 1 结束进程，不等仍打开的连接与定时器；同一个错误因此输出两份。入口顶层的 `await` 失败也这样记录，`origin` 为 `unhandledRejection`，如 `main.ts` 中的 `await bootstrap()` 因端口被占用而失败、`cli.ts` 中的命令抛出错误。监听在入口自己的代码开始执行时注册，入口导入的模块在加载时抛出的错误发生在这之前，没有这条日志，只有 Node.js 的文本错误栈。
- `pnpm dev` 把应用的标准输出与标准错误一起交给 pino-pretty，按 `.pino-prettyrc.json` 显示为 `[时间] 级别: [context] message`，其余字段缩进列在下面，`pid` 与请求头不显示；不是 JSON 的行（如 Node.js 的错误栈）原样输出。`pnpm start` 不格式化，日志是原始的 JSON。格式化放在开发脚本的管道里，不按环境给 pino 配置 transport，应用在任何环境下的输出都相同。

### 数据库

- 用 Drizzle ORM 与 Nest 官方的 `@nestjs/drizzle` 连接 PostgreSQL，写法同 NestJS 文档的 [Drizzle](https://docs.nestjs.com/data/drizzle)。`app.module.ts` 以 `DrizzleModule.forRootAsync()` 注册，参数由 `src/database/database.config.ts` 的 `createDrizzleOptions()` 生成；模块是全局的，各模块不必导入。注入写 `@InjectDrizzle() private readonly db: Database`，`Database` 是 `src/database/database.ts` 导出的类型，用 `import type` 导入。
- 驱动是 drizzle-orm 自带的 `drizzle-orm/postgres`，不是 NestJS 文档用的 `pg`（node-postgres）。理由：
  - 查询的时限到了，它向服务器发取消请求，服务器上的查询随之停止；pg 的 `query_timeout` 只在客户端一侧，服务器上的查询继续执行。
  - Drizzle 的批量写入、`pipeline`、数据变更捕获等新功能只支持这个驱动。
  - 驱动随 drizzle-orm 安装，不用另装 `pg` 与 `@types/pg`。

  代价是 Drizzle 把它标为内部包，没有支持承诺，破坏性变更可能不预告：drizzle-orm 写精确版本，升级后运行全部测试，业务代码不直接依赖驱动（见下一条）。注入的 `db.$client` 是 `@nestjs/drizzle` 创建的驱动连接池。

- 业务代码只用 Drizzle 的查询接口，不直接依赖驱动，换驱动时只改 `src/database/`：
  - `db.$client` 只在 `src/database/` 中使用。
  - `db.execute()` 返回驱动自己的结果对象，原生 SQL 的列按驱动的规则解码（如 `int8` 是 JS 的 `bigint`）。在调用它的地方把结果转成自己定义的类型，不把它的返回值传出去。
- `db` 上的单条查询不独占连接：驱动把它交给负载最轻的连接，连接池占满后多个查询排在同一条连接上依次执行。会话级的 `SET` 留在连接上，影响之后用到这条连接的查询；手写的 `BEGIN` 会把排在后面的别的查询也包进事务。这两类语句不要经 `db.execute()` 发送：事务用 `db.transaction()`，只在事务内生效的设置用 `SET LOCAL`。
- 连接参数由 `connectionConfig()` 取自 `DATABASE_*` 变量，每一项都显式传入：驱动遇到没传的项（以及端口 0 这类假值）会改读 `PGHOST`、`PGPORT`、`PGUSER`、`PGPASSWORD`、`PGDATABASE`。会话时区固定为 UTC，不随数据库服务器的设置变化。
- `DATABASE_SSL` 为 `verify-ca` 或 `verify-full` 时，服务器证书按 Node.js 信任的根证书校验。Node.js 默认只信任自带的根证书，不读操作系统的证书库：数据库的证书由私有 CA 签发时，用 Node.js 的 `NODE_EXTRA_CA_CERTS` 环境变量指定 CA 证书文件；CA 已装进系统证书库（如容器镜像中）时，设置 `NODE_USE_SYSTEM_CA=1`。
- 事务中空闲超过 60 秒（上一条语句已完成，下一条还没发出）时，服务器终止这条连接，事务回滚；连接池随后另建连接，照常使用。这是 PostgreSQL 的 `idle_in_transaction_session_timeout`，由 `connectionConfig()` 的 `idleInTransactionSessionTimeout` 在建立连接时设置，单条语句执行得再久也不受它限制，事务回调中的写法见下一条。被终止时应用收到的错误只有 `connection is closed`，原因记在数据库服务器的日志中：`terminating connection due to idle-in-transaction timeout`。
- 事务的写法：
  - 用 `db.transaction(async (tx) => { … })` 开事务，回调中的查询都经 `tx`。要在调用方的事务中执行的方法以参数接收 `tx`，不用 `@nestjs-cls/transactional` 这类经请求上下文传递事务的插件：哪些查询在事务中，从调用处的参数就看得出来。
  - `tx` 只在回调中使用，不存入字段、闭包或请求上下文，也不从回调返回：事务结束后 `tx` 仍能执行查询，查询发到已归还连接池的连接上，不在原事务中，类型检查也拦不住。
  - 回调中只做数据库操作，网络请求、计算密码哈希这类耗时的操作放在事务之前或之后：事务开着时一直占着连接与行锁；连接中途被数据库终止时（如上一条的空闲时限），事务也要等回调返回才结束，这期间连接仍占着连接池的一个位置。
  - 不在事务回调中调用认证库签发、刷新与吊销令牌的方法：它们写刷新令牌存储，存储注入的是 `db`，而驱动的连接池拒绝在自己的 `transaction()` 回调中使用 `db`（`txGuard`），调用报错。认证状态本就独立于业务事务写入，见 Nest 文档 Authentication 的「The store contract」：「None takes your transaction: authentication state is written on its own, never as part of a business transaction.」业务写入之后要签发或吊销令牌时，等事务提交后再调用。
- 关系查询（`db.query`）的过滤条件一律写操作符，如 `where: { id: { eq: id } }`、`where: { deletedAt: { isNull: true } }`，不写裸值 `where: { id }`：裸的 `Date` 条件被忽略，查询没有 `WHERE`；值为 `undefined` 或 `null` 的字段在运行时报错，类型检查不拦。动态拼出的条件先去掉值为 `undefined` 的字段。
- 建立连接与在连接池中等待空闲连接，各自最多 30 秒，超时报错。连接池最多 10 个连接（`database.config.ts` 中的常量 `DATABASE_POOL_MAX`，与驱动的默认值相同）；空闲 60 秒的连接关闭（驱动默认不关闭）：驱动不开 TCP keepalive，也没有开启它的选项，防火墙或 NAT 悄悄丢掉的空闲连接，取出后要等 TCP 超时才失败。驱动不支持 LISTEN/NOTIFY。连接池在 `onApplicationShutdown()` 中关闭，晚于停机前的等待，见[健康检查与停机](#健康检查与停机)。
- 表结构写在 `src/database/schema/`，每张表一个文件，以表名命名，如 `users.ts`；表的行类型与读取时选的列（如 `User`、`userColumns`）写在表所在的文件，其他文件从这里导入。`schema/index.ts` 只导出全部的表，新加的表要加进去：drizzle-kit 按它生成迁移，`relations.ts` 按它定义关系。
  - Nest 文档 Authentication 与 Drizzle 的示例把表写在一个 `schema.ts` 中。Drizzle 文档说一个文件适合表不多的情况（「This approach works well if you don't have too many table models defined」），模板面向表多的大应用，用它「Schema in multiple files」的写法。
  - 表不放进各功能模块：迁移与关系针对的都是全部的表，外键也跨模块引用，如 `refresh_tokens` 引用 `users`。
- 接口的请求与响应结构手写在模块的 `<模块名>.schemas.ts` 中，不从表派生。增删改查的接口与表形状相近，但接口是对外的约定，表是内部实现：从表派生时，表的改动（如某列改为可为空、加了枚举值）不经确认就改变了接口；两者也会逐渐不同，如响应带计算或关联的字段，请求带不对应列的字段（如明文密码）。Drizzle 文档说 `drizzle-orm/zod` 从表生成的查询结构「can be used to validate API responses」，这里不这样用；Nest 文档中接口的结构也是手写的。
- 接口的结构与表在类型上关联，由编译器检查：
  - 响应：`@ResponseSchema()` 检查处理方法的返回值，见[响应的字段](#响应的字段)。
  - 请求：请求结构的输出经服务传给仓库，仓库写入方法的参数类型从表的 `$inferInsert` 取，如 `UsersRepository` 的 `CreateUserValues`，请求的类型与列不兼容时编译报错。
  - 类型查不到的取值约束（如长度、格式）是业务规则，写在请求的结构中。
- 后端内部要按表的形状校验数据时（如批量导入），用 `drizzle-orm/zod` 从表生成基础结构：写在表所在的文件，以表名的单数命名，如 `userInsertSchema`（`createInsertSchema()`）、`userSelectSchema`、`userUpdateSchema`，只导出用到的。
- 表之间的关系写在 `relations.ts`，用 Drizzle 1.0 的 `defineRelations()`，它只影响 `db.query` 的关系查询，外键仍写在表结构中。改动表结构后运行 `pnpm db:generate`，drizzle-kit 对照 `drizzle/` 中的快照生成新的迁移文件，迁移文件与快照一同提交；再运行 `pnpm db:migrate` 在本地的库上执行。`drizzle.config.ts` 不写连接参数，drizzle-kit 只用来生成迁移，不用它执行迁移：`drizzle-kit migrate` 不加锁，生产环境还要装上这个开发依赖；`drizzle-kit push` 不经迁移文件直接改库，不要用在共享的数据库上。
- 建表的约定：
  - 表用 `drizzle-orm/pg-core` 的 `snakeCase.table()` 定义，列名由属性名转成蛇形，如 `passwordHash` 对应 `password_hash`，不逐列写列名。
  - 各表共用的列由 `src/database/columns.ts` 的函数生成：主键 `id()`、创建与更新时间 `timestamps()`、带时区的时间 `timestamptz()`。
  - 主键是 UUID v7，插入时由应用生成（uuid 库的 `v7`），数据库不设默认值：生成 UUID v7 的 `uuidv7()` 到 PostgreSQL 18 才有。v7 以毫秒时间开头，新行的主键在索引中大致排在末尾，不像随机的 v4 那样分散。
  - 创建与更新时间由应用取值：经 Drizzle 插入时两列都取当前时间，经 Drizzle 更新时 `updated_at` 取当前时间；数据库不设默认值，与认证库写入刷新令牌的时间同用应用的时钟。手写 SQL 写入时，`id`、`created_at` 与 `updated_at` 要自己提供。
  - 引用其他表的列加外键，并为这一列建索引，`ON DELETE` 的行为显式写出，如 `refresh_tokens.user_id` 引用 `users.id`，`onDelete: "cascade"`：删除用户时一并删除其刷新令牌。依据 GitLab 的 [Foreign keys and associations](https://docs.gitlab.com/development/database/foreign_keys/)：加外键时「you must always add an index first」，PostgreSQL 不自动为引用列建索引，没有索引时删除被引用的行要扫描整张引用表；「Every foreign key must define an `ON DELETE` clause」。
- 已执行的迁移文件只增不改，要修正结构就再生成一个迁移：迁移器只按文件名判断哪些迁移已执行，不比对内容，改动不会执行，也不报错，数据库与仓库中的结构从此不一致。
- 一次执行的全部待执行迁移在同一个事务中，其中一个失败时全部回滚。因此：
  - `CREATE INDEX CONCURRENTLY` 等不能在事务中执行的语句不写进迁移，在发布流程之外单独执行。
  - 给已有的枚举加值（`ALTER TYPE … ADD VALUE`）与使用新值分两次发布：新值要等事务提交后才能使用，同一批迁移中使用它，迁移失败，报 `unsafe use of new value`。枚举在同一批迁移中新建时不报错，所以从空库建起的测试数据库发现不了这个问题。
- 迁移只由 `migrate` 命令执行，它调用 `src/database/migrations.ts` 的 `runMigrations()`：开发时 `pnpm db:migrate` 从源码运行，`pnpm dev` 启动前先运行它；构建后 `pnpm cli migrate`，容器中 `node dist/cli.mjs migrate`。发布流程在启动新版本之前运行它，如在 Kubernetes 中作为单独的 Job 运行。命令只要求连接数据库的环境变量，日志与失败时的退出码见[命令](#命令)。
  - 应用不执行迁移，启动时检查：`createDrizzleOptions()` 先调用 `assertMigrationsApplied()`，`drizzle/` 中有迁移尚未在数据库中执行时应用启动失败，错误中列出这些迁移；检查通过后才交给模块创建连接池。判断同迁移器：名称不在迁移记录表 `drizzle.__drizzle_migrations` 中的迁移尚未执行。数据库中多出代码里没有的迁移不算错误：滚动更新时发布流程已为新版本执行迁移，旧版本的实例照样要能启动。
  - NestJS 文档以 `drizzle-kit migrate` 执行迁移，也给出在 `forRootAsync()` 的工厂中迁移的写法，并提醒：「When several instances of your application start at the same time, each of them tries to apply the migrations. In such deployments, run `drizzle-kit migrate` as a separate step of your release process instead.」模板面向多实例部署，按这条提醒在发布流程中迁移：迁移失败时新版本不启动，旧版本照常服务；应用的账号不需要改动结构的权限；迁移耗时不计入应用的启动，`startupProbe` 不必为它留时间。
  - 命令先在一条专用连接上取 PostgreSQL 的会话级咨询锁，再执行迁移：Drizzle 的迁移器自己不加锁，同时开始的两次迁移会各自执行同一批迁移。发布流程重试或重复触发时，同一数据库上同时运行的几次 `migrate` 依次执行，后执行的发现没有待执行的迁移。锁被占用时一直等待，日志「另一个进程正在迁移，等待它结束」，等待的上限是发布任务自己的时限；迁移结束或进程退出时锁随连接释放。持锁的进程卡住（如停止响应或网络中断）时，服务器在连接空闲 60 秒后终止会话，锁随之释放：迁移事务中按空闲事务的时限；迁移器在事务之前建表、读取已执行的迁移，以及提交之后到关闭连接之前，连接在事务外，按迁移连接上设置的 PostgreSQL `idle_session_timeout`。
  - 咨询锁绑定在数据库会话上，迁移要直连数据库，或经会话级的连接池（如 PgBouncer 的 `pool_mode = session`）。经 PgBouncer 的事务级连接池时，加锁与之后的语句可能落在不同的服务器连接上，锁不起作用，锁也可能留在别的连接上不释放。
- 迁移要同时兼容新旧两个版本的代码：滚动更新时，迁移执行之后、旧版本的实例全部停止之前，旧版本仍在新的结构上运行。旧代码不兼容的改动（如删列、改列名）分两次发布：先发布不再使用这一列的代码，下一次发布再删列。
- 应用只读写数据，`migrate` 命令要能改动结构，两者可以用不同的数据库账号，应用的账号就没有改动结构的权限。以超级用户执行一次（账号名、密码与库名按实际修改）：

  ```sql
  create role migrator login password '…';
  create role app login password '…';
  -- 迁移账号拥有这个库，能建模式，也能在 public 模式中建表：PostgreSQL 15 起，普通账号默认不能在 public 中建表。
  create database app owner migrator;
  -- 连接新建的库再执行。迁移账号之后建立的模式（包括迁移记录所在的 drizzle 模式）、表与序列，应用账号都能使用：
  -- 读写表，为 serial 列与显式的序列取号。
  alter default privileges for role migrator grant usage on schemas to app;
  alter default privileges for role migrator grant select, insert, update, delete on tables to app;
  alter default privileges for role migrator grant usage on sequences to app;
  ```

  `migrate` 命令以 `migrator` 连接，应用与其他命令以 `app` 连接。默认权限只作用于之后建立的模式、表与序列，要在第一次迁移之前执行；库中已有这些对象时，另对已有的执行 `grant`。`test/database-privileges.test.ts` 按这些语句建立账号，验证应用以 `app` 启动并处理请求。

- 迁移目录 `drizzle/` 按当前工作目录解析：在项目根目录运行应用与命令，部署时让 `drizzle/` 位于工作目录下。
- `/readyz` 检查数据库：`select 1` 在 1 秒内返回为通过，否则返回 503，响应体的 `error.database` 说明原因。到时检查的查询随之取消（terminus 把 `signal` 传给驱动）：查询正在执行时，驱动向服务器发取消请求，服务器上的查询随之停止，连接回到连接池继续使用。网络中断时取消请求也到不了服务器，5 秒后驱动关闭这条连接，卡住的连接不会再被取用。建立新连接失败时（如数据库拒绝连接、网络中断），连接池在后台重试，间隔从 50 毫秒起逐次翻倍，最长 2 秒；重新连上之前的检查返回 503。连接池已满时，检查排在其他查询之后：驱动默认让查询共享连接，检查排在负载最低的连接上执行中的查询之后，到时只在本地失败，不发取消请求，不影响前面的查询，排着的 `select 1` 之后照样执行、结果丢弃；连接都被事务等独占时，检查排队等待空闲连接，排队不随检查取消，最多 30 秒，取得连接后不发出查询，连接直接归还。

### 登录与令牌

- 用 Nest 官方的 `@nestjs/authentication`，写法同 NestJS 文档 [Authentication](https://docs.nestjs.com/security/authentication) 的「Issue tokens to the mobile app」：用户名与密码换取令牌，客户端在请求头 `Authorization: Bearer <访问令牌>` 中带访问令牌认证，用刷新令牌换取新的令牌。没有注册、找回密码、两步验证与登录限速。
- 适用于面向手机应用、桌面程序、其他服务等多种客户端的后端接口。浏览器中的前端只能把令牌存在脚本读得到的地方（内存、`localStorage` 等），页面上的一处 XSS 就能读走令牌。OWASP 的 [HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage)：「A single Cross Site Scripting can be used to steal all the data in these objects, so again it's recommended not to store sensitive information in local storage.」以浏览器为主的项目改用会话 Cookie（`HttpOnly`，脚本读不到），见 Nest 文档的「Add sign-up and sign-in」。
- 接口如下。三个令牌接口在 `src/modules/auth/auth.controller.ts` 的 `AuthController` 中，同 NestJS 文档的教程 [Build a REST API with JWT authentication](https://docs.nestjs.com/tutorials/rest-api-jwt-authentication)；`/api/me` 下的两个接口在同目录的 `me.controller.ts` 中：

  | 接口                           | 登录 | 说明                                                                                                                                                                 |
  | ------------------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `POST /api/auth/token`         | 不要 | 请求体 `{ username, password }`。成功时返回 200 与令牌；用户名不存在与密码错误都返回 401，消息相同；密码为空时返回 400                                               |
  | `POST /api/auth/token/refresh` | 不要 | 请求体 `{ refreshToken }`。成功时返回 200 与新的令牌，交来的刷新令牌随之用掉；刷新令牌未知、过期、已用过、已吊销，或签发之后修改过密码时返回 401                     |
  | `POST /api/auth/token/revoke`  | 不要 | 请求体 `{ refreshToken }`。吊销它所在的令牌族，即在这台设备上登出，返回 204；未知的刷新令牌也返回 204，同 RFC 7009：未知的令牌与吊销成功的回答相同（RFC 规定为 200） |
  | `GET /api/me`                  | 要   | 返回 200 与当前用户                                                                                                                                                  |
  | `POST /api/me/password`        | 要   | 请求体 `{ currentPassword, newPassword }`。成功时返回 200 与新的令牌，见下文的「修改密码」                                                                           |

  令牌为 `{ accessToken, refreshToken, expiresIn }`，`expiresIn` 是访问令牌的有效秒数。用户为 `{ id, username, passwordChangeRequired }`，结构是 `src/modules/users/users.schemas.ts` 的 `userResponseSchema`。

- 令牌用认证库的默认设置：
  - 访问令牌是以 `JWT_SECRET` 签名的 JWT（HS256），15 分钟后过期。
  - 刷新令牌是随机字符串，`refresh_tokens` 表只存它的 SHA-256。每个刷新令牌只能用一次，签发后 30 天内不用就过期。一次登录与之后刷新出的令牌属于同一个令牌族，令牌族自登录起最长 90 天，到期后要重新登录。
  - 用过的刷新令牌再次出现，说明它被两方持有，认证库吊销整个令牌族，双方都要重新登录。同一个刷新令牌被并发刷新也算再次出现，客户端要等一次刷新完成再发起下一次。
  - 吊销只作用于刷新令牌。已签发的访问令牌在过期之前仍然有效：在一台设备上登出后，那台设备的访问令牌最多还能用 15 分钟。Nest 文档：「Access tokens that were already issued stay valid until they expire, which is why they only last 15 minutes.」修改密码例外，见下文。
- 全局的认证守卫让每个路由默认要求有效的访问令牌，没有或无效时返回 401。不需要登录的路由标注 `@Public()`，如探针与三个令牌接口；登录与否都能访问、登录时要读当前用户的路由标注 `@Authenticate({ optional: true })`。处理方法用 `@CurrentUser()` 取当前用户，类型是 `src/database/schema/users.ts` 的 `User`（由 `src/modules/auth/auth-types.ts` 声明），不含密码哈希；`User` 的列见 `userColumns`，读用户的查询只选这些列。
- `JwtAuth.validate()`（`src/modules/auth/jwt-auth.provider.ts`）在每个请求中按令牌的 `sub` 读一次用户，取用户当前的状态，同 Nest 文档：「Keep facts that can change, such as roles, out of `claims`」。
- 签发与刷新令牌都经 `src/modules/auth/auth.service.ts` 的 `AuthService`，它负责写入与比较会话版本，见下文的「修改密码」；直接调用 `TokenService.issue()` 签发的令牌没有这个声明，不能通过认证。密码的校验与修改在 `CredentialsService`，不涉及令牌。新加登录方式时，在 `AuthService` 中加签发的方法。
- 认证库的存储是 `src/modules/auth/auth.store.ts` 的 `AuthStore`，同 Nest 文档 [Keep sessions and tokens in your database](https://docs.nestjs.com/security/authentication#keep-sessions-and-tokens-in-your-database) 中的 `DrizzleAuthenticationStore`：用到的存储契约都由这一个类实现，这里只有刷新令牌。名称与文档不同：
  - 不带 ORM 的前缀：文档并列 Drizzle 与 TypeORM 两种写法，用前缀区分；项目只用 Drizzle，业务模块的命名不写它，同 `UsersRepository`。
  - 用模块名 `Auth`，同 `auth.module.ts`、`auth.config.ts`：一个模块只有一个这样的存储；也不与认证库登记存储的 `AuthenticationStorage` 只差几个字母。
  - 表同文档中的 `refresh_tokens`，只是 `user_id` 是引用 `users.id` 的 uuid 外键。保存新令牌时删除令牌族已到期的令牌，不另设定时清理；令牌族到期之前，它的令牌（包括用过的）都留在表中，用来发现再次出现的刷新令牌。
  - `test/auth-store.test.ts` 用认证库自带的存储契约测试检查它，包括并发的情况；契约测试不检查的清理另有用例。
- 跨域：不开启 CORS。网页前端与 API 不同源时，浏览器对带 `Authorization` 的请求先发预检请求，要在 `setupApplication()` 中调用 `app.enableCors()`，列出前端的来源，见 Nest 文档 [CORS](https://docs.nestjs.com/security/cors)。不开启 Nest 的 CSRF 防护：CSRF 利用浏览器自动附带的 Cookie，访问令牌由客户端写进请求头，其他站点的页面拿不到它。
- 修改密码：
  - 当前密码错误时返回 400，密码不变；新密码不符合规则时返回 400，`message` 列出不满足的规则。
  - 成功后新密码生效，返回 200 与新的令牌，客户端换用新的令牌。这个用户此前签发的访问令牌与刷新令牌全部失效，包括发出这次请求的设备上的。签发新令牌失败时返回 500，密码已经修改，要用新密码重新登录。
  - 会话版本：`users.session_version` 随新密码在同一条语句中加一。签发令牌时把当时的版本写进令牌族的声明 `sessionVersion`，刷新出的访问令牌都带着它；认证访问令牌与刷新令牌时都与用户当前的版本比较，不同即失效（`isCurrentSession()`）。所以修改密码后，已签发的访问令牌在下一个请求就失效，不等到过期，刷新令牌再用时返回 401。失效的令牌族不吊销，与其他令牌族一样留在表中，到期后由保存新令牌时的清理删除。
  - 写入密码只按用户 id，不带条件，同 Nest 文档的 `updatePasswordHash()`。校验密码之后、写入之前，同一用户的密码可能被另一个请求写入，后写入的生效。考虑过的情况：
    - 登录与修改密码同时进行：登录签发的令牌带着旧的会话版本，同样失效。
    - 两个修改密码的请求都通过了校验：后写入的新密码生效，先写入的请求返回的令牌不能通过认证。
    - 调高哈希参数后用户第一次登录，按新参数重新计算哈希期间密码被修改：重新计算的旧密码哈希覆盖新密码，修改密码返回成功，之后旧密码能登录、新密码不能。
    - 后两种不处理：另一次写入要恰好落在校验与写入之间，这段时间约是两次计算哈希，正常使用碰不到。以校验时读到的值为写入条件或用事务都只防这个窗口，却要在仓库、服务与调用处多出参数与分支。Nest 文档要求写成一条带条件语句的是只能生效一次的操作：「Whatever decides that something works only once is one conditional statement, never a read followed by a write.」刷新令牌由 `AuthStore` 这样写，写密码不在此列。
  - 新加使已签发的令牌失效的写入时，同修改密码与重置密码，在同一条语句中递增 `session_version`，不另行吊销刷新令牌；要给发出请求的设备签发新令牌时，用写入后读出的用户调用 `AuthService` 签发的方法。
- 设置的密码（修改密码时的新密码、`hash-password` 命令输入的密码、重置密码时随机生成的密码）按 NFKC 规范化后为 10 到 128 位，只能由英文字母、数字与英文符号组成，不含空格，大写字母、小写字母、数字与符号都要有。修改密码时，新密码还不能与当前密码相同。登录只做 NFKC 规范化，限 1 到 128 位，不检查规则。规则写在 `src/modules/auth/auth.schemas.ts` 的 `newPasswordSchema`，与当前密码的比较在 `changePasswordSchema`。
  - 四类字符用于满足网络安全等级保护对身份鉴别信息复杂度的要求，见 GB/T 22239-2019《信息安全技术 网络安全等级保护基本要求》安全计算环境中的身份鉴别；标准不规定字符种类，四类字符是这里的取法。Nest 文档的示例只限长度（12 到 128 位）；NIST SP 800-63B-4 的 [Password Verifiers](https://pages.nist.gov/800-63-4/sp800-63b.html#passwordver) 要求单因素认证的密码至少 15 位，禁止组合规则。这里与二者不同。
  - 代价：用户常以可预测的方式满足组合规则，如 `Password1!`，强度的提升小于预期；不能用含空格的短语或中文作密码。
- 初始管理员：应用启动、检查迁移之后，没有用户名为 `admin` 的用户时创建它（`InitialAdminService`），密码哈希取自 `ADMIN_PASSWORD_HASH`，登录后不必修改密码。
  - 环境变量中只放哈希，不放密码：Secret、进程的环境变量与 `.env` 中留下的是与数据库中相同的哈希，拿到它不能直接登录。
  - 生成：构建后运行 `pnpm cli hash-password`，在终端中输入两次密码，输入时不回显，密码要符合上文设置密码的规则。标准输出只有哈希，提示写到标准错误。在容器中运行 `node dist/cli.mjs hash-password`，`docker run` 与 `kubectl exec` 要加 `-it`，标准输入不是终端时命令失败；加了 `-t`，提示与哈希合成一路输出，从终端复制最后一行。要在脚本中只取哈希，在本地用同一版本运行 `pnpm cli hash-password`，哈希的参数同样取自 `passwordHasherOptions`。哈希中有 `$`，写进 `.env` 或 shell 命令时用单引号括起来。
  - `.env.example` 中是开发用的密码 `Dev-Admin-1` 的哈希，复制为 `.env` 后以 `admin` 与这个密码登录。部署时用来自 Secret 的值。
  - 没有管理员时，`ADMIN_PASSWORD_HASH` 没有设置、不是密码哈希（如误填了明文），或不是按当前参数计算的（如认证库升级后改了默认参数），应用启动失败。参数取自 `src/modules/auth/auth.config.ts` 的 `passwordHasherOptions`，应用与 `hash-password` 命令共用。
  - `admin` 已存在时什么也不做：重启不重置它的密码，也不读 `ADMIN_PASSWORD_HASH`：没有设置，或值不是按当前参数计算的密码哈希，也能启动；设为空字符串时与其他变量一样，校验环境变量时报「不能为空」。多个实例同时启动时只有一个创建成功，也只有它记日志。
- 重置管理员密码：忘记 `admin` 的密码时，运行 `pnpm cli reset-admin-password`，在容器中运行 `node dist/cli.mjs reset-admin-password`。
  - 新密码随机生成，是 24 位英文字母、数字、`-` 与 `_`，符合上文设置密码的规则。标准输出只有这一行，日志写到标准错误。新密码留在终端的输出中，登录并修改密码后失效。
  - 在自己的终端中运行，如 `kubectl exec <pod> -- node dist/cli.mjs reset-admin-password`。命令不读输入，不用加 `-it`；加 `-t` 分配终端时，容器中的标准输出与标准错误合成一路，新密码与日志混在一起。不以 Kubernetes 的 Job 等收集标准输出的方式运行：新密码会进入日志，能读日志的人可以抢先以它登录、改掉密码。
  - 新密码的哈希与递增的会话版本在同一条语句中写入，同修改密码，`admin` 此前签发的令牌全部失效；同时标记须先修改密码，见下一条。
  - 命令创建与应用相同的 Nest 应用，要求应用的全部环境变量，见[命令](#命令)。只重置 `admin`，不能指定用户：模板没有用户管理。业务在 `CredentialsService.resetPassword()`，按用户名重置。
- 须先修改密码：`users.password_change_required` 为真时（重置密码后），全局守卫 `PasswordChangeGuard` 以 403 拒绝这个用户的请求（以下几个路由除外），响应体的 `errorCode` 为 `password_change_required`。`/api/me` 与修改密码标注了 `@AllowBeforePasswordChange()`，三个令牌接口是 `@Public()` 的路由，没有当前用户，都不受限。修改密码后标记清除。客户端登录后按 `/api/me` 返回的 `passwordChangeRequired` 转到修改密码的界面；新加的、这类用户也要能用的路由在处理方法上标注 `@AllowBeforePasswordChange()`。它只能标在方法上，标在控制器上时编译报错：同一控制器中以后新加的路由默认仍受限。
- 与 Nest 文档示例的不同：
  - 比较会话版本：示例的访问令牌在修改密码后仍然有效，直到过期，最长 15 分钟；这里比较令牌中的会话版本，修改密码后立即失效。`validate()` 本就每个请求读一次用户，比较不增加查询；刷新令牌时多一次按主键的查询。示例由控制器直接调用 `TokenService` 签发与刷新；这里都经 `AuthService`，刷新时在传给 `TokenService.refresh()` 的 `claims` 函数中比较，写法同文档切换工作区的示例。
  - 修改密码不吊销刷新令牌：文档的「Production checklist」要求修改密码后结束其他会话与刷新令牌（`TokenService.revokeAll()`），理由是「Whoever knew the old password may still be signed in.」这里由会话版本做到，此前签发的令牌族刷新时被拒绝，吊销与它重复，不另做。使已签发的令牌失效只用这一种机制，同 Django 的 [Session invalidation on password change](https://docs.djangoproject.com/en/stable/topics/auth/default/#session-invalidation-on-password-change)：会话中存密码哈希的 HMAC，每个请求比较，「This allows a user to log out all of their sessions by changing their password.」
  - 修改密码返回新的令牌：示例的修改密码面向会话 Cookie，轮换当前会话并结束其他会话；这里给发出请求的设备签发带新会话版本的令牌，这台设备不必重新登录。
  - `/me` 在 auth 模块：文档与教程把 `MeController` 放在 users 模块（`src/users/me.controller`）；这里修改密码要用 auth 模块的 `CredentialsService` 与 `AuthService`，auth 模块导入 users 模块，放在 users 模块会使两个模块相互导入。
  - `accessToken` 不设 `issuer` 与 `audience`：密钥只有本应用持有，也只有本应用校验令牌。多个服务要校验同一批令牌时，按 Nest 文档改用 ES256 的密钥对，并设置这两项。
- 部署要用 HTTPS：访问令牌与刷新令牌都以明文出现在请求中，拿到就能使用。`JWT_SECRET` 来自 Secret，用 `openssl rand -base64 32` 生成。更换它之后，已签发的访问令牌全部失效；刷新令牌不受影响，客户端刷新后得到用新密钥签名的访问令牌。
- 部署时设 `NODE_ENV=production`，同 Nest 文档「Production checklist」的第一条：这时用到的功能缺少存储，认证库拒绝启动。其他取值下它把刷新令牌存在进程内存中，重启后丢失，多个实例之间也互不可见。存储由 `AuthStore` 在构造函数中登记。
- 部署要求：计算一次密码哈希（登录、修改密码）用 scrypt，按认证库的默认参数约占 128 MiB 内存，在 libuv 线程池中执行。线程池默认 4 个线程，同时最多计算 4 个，其余排队；排队期间同样用线程池的文件读写与 `dns.lookup()`（按主机名建立连接时）也要等待。实测只计算哈希的 Node.js 26 进程，起始常驻内存约 98 MiB：4 个同时计算时峰值约 610 MiB，8 个时仍约 610 MiB，耗时约翻倍；设 `UV_THREADPOOL_SIZE=8` 后 8 个同时计算时约 1.1 GiB。容器的内存上限要比应用平时的用量多出线程池大小乘 128 MiB，否则登录集中时进程可能因内存不足被终止。

### 健康检查与停机

- `GET /livez` 是存活探针，只反映进程本身，不检查数据库等外部依赖：否则依赖出故障时，Kubernetes 会反复重启所有 Pod。
- `GET /readyz` 是就绪探针，依赖的检查放在这里，失败时 Pod 暂时不接收流量。它检查数据库，见[数据库](#数据库)。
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

  之后进程以收到的信号结束。收到 `SIGINT` 时不等待，其余步骤相同。请求要用的资源在 `onApplicationShutdown()` 中释放，`@nestjs/drizzle` 关闭连接池也在这一步：`onModuleDestroy()` 在等待之前执行，在那里释放时，等待期间的请求会因资源已关闭而失败。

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

### 命令

- 管理命令都经命令入口 `src/cli.ts`（构建为 `dist/cli.mjs`）运行：`pnpm cli <命令>`，在容器中运行 `node dist/cli.mjs <命令>`。`pnpm cli --help` 列出全部命令，`pnpm cli help <命令>` 显示一个命令的帮助。`main.ts` 只启动应用。

  | 命令                   | 作用                                                                                       | 启动什么、校验哪些环境变量                                                      |
  | ---------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
  | `migrate`              | 执行尚未执行的迁移，见[数据库](#数据库)                                                    | 不创建 Nest 应用，只连数据库，只校验连接数据库的变量（`validateDatabaseEnv()`） |
  | `hash-password`        | 在终端中输入初始管理员的密码，输出 `ADMIN_PASSWORD_HASH` 的值，见[登录与令牌](#登录与令牌) | 不创建 Nest 应用，不连数据库，不校验环境变量                                    |
  | `reset-admin-password` | 重置 `admin` 的密码，输出随机生成的新密码，见[登录与令牌](#登录与令牌)                     | 创建与应用相同的 Nest 应用，校验应用的全部环境变量                              |

- 命令的结果写到标准输出，如哈希与新密码；日志是 JSON，字段与级别同应用的日志，都写到标准错误。部署脚本与 Kubernetes 的 Job 按退出码判断成败：
  - 命令抛出错误时同应用启动失败：`cli.ts` 不捕获它，由 `logUncaughtErrors()` 记一条 `fatal` 日志，再由 Node.js 把错误栈以文本写到标准错误，以退出码 1 结束进程，见[日志](#日志)。命令中也不要捕获后只设退出码：那样进程要等打开的连接都关闭才退出，而创建 Nest 应用时生命周期钩子出错（如库中没有管理员，又没设 `ADMIN_PASSWORD_HASH`），Nest 不返回应用，已打开的数据库连接无从关闭，要等连接池的空闲时限（60 秒）。`hash-password` 在取消等预期的情况下只设退出码，这时没有打开的连接。
  - 创建 Nest 应用时，创建模块与 provider 出错（如环境变量无效、连不上数据库），同应用启动失败，Nest 记下 `error` 日志后以退出码 1 结束。
  - 命令名或选项写错时，commander 把报错以英文文本写到标准错误，退出码为 1。
- 加命令：
  - 在 `src/commands/` 中写一个返回 commander 的 `Command` 的函数，文件名为 `<命令>.command.ts`，在 `cli.ts` 中用 `addCommand()` 注册，同 commander 文档中的 `.addCommand(build.makeBuildCommand())`。命令说明用中文。
  - 要用应用的服务时，在 `src/commands/application-context.ts` 的 `withApplicationContext()` 的回调中用 `app.get()` 取，同 Nest 文档的 [Standalone applications](https://docs.nestjs.com/standalone-applications)。它与 `main.ts` 用同一个根模块与环境变量校验：只校验命令用到的变量时，缺 `JWT_SECRET` 等变量也能通过校验，到用它的 provider 才失败。创建时与应用启动一样检查迁移、检查初始管理员，只是不监听端口；`app.get()` 取得的服务直接调用，不经过中间件、守卫、管道与拦截器。业务写在服务中，命令只处理参数与输出，同控制器。
  - 不用应用的服务时，不创建 Nest 应用，只校验命令自己读的环境变量，如 `migrate`。
  - `src/commands` 与 `main.ts`、`cli.ts` 一样在最上层，导入根模块与各模块的服务；其他目录不导入它。
- 帮助中 commander 自带的文字是英文，如 `Usage:`、`Options:` 与 `display help for command`，不改成中文：commander 没有本地化的设置，汉化只能对照它内部的英文原文逐条替换。标题在 `configureHelp()` 的 `styleTitle()` 中替换，帮助选项与 `help` 命令的说明在每个命令上设置（`helpOption()`、`helpCommand()`，或用 `copyInheritedSettings()` 从程序复制）；升级 commander 后原文一变，替换就不再生效，也不报错。报错（如 `error: unknown command`）由代码拼出英文，只能经 `configureOutput()` 整条改写，汉化了帮助，报错仍是英文。
- 不用 Nest 文档推荐的 nest-commander。文档的[从 Django 迁移](https://docs.nestjs.com/migrating/django)一章：「For commands with arguments, options and help text, as `BaseCommand` gives, use nest-commander」。不用的理由：
  - 它运行任何命令都先启动整个根模块，不连数据库的 `hash-password` 与不要求应用全部环境变量的 `migrate` 不能放进同一个入口。
  - 默认行为要改：它关闭 Nest 的日志；命令抛出错误时只把错误消息写到标准错误，进程仍以 0 退出，部署脚本看不出命令失败。
  - 它是第三方包，文档说明「`nest-commander` is a third-party package and is not managed by the NestJS core team」。

  这里直接用它底层的 commander，Nest 自己的命令行工具 `@nestjs/cli` 也用它；加上 Nest 文档的独立应用，命令、参数、选项与帮助都有。

## 测试

- 单元测试命名为 `*.test.ts`，放在被测源码旁边；启动应用或连接数据库的测试放在 `test/`，同样命名为 `*.test.ts`，其中经 HTTP 发请求的称为请求测试。`vite.config.ts` 的 `test.projects` 把它们分成两组：`unit` 是 `src/` 中的单元测试，`integration` 是 `test/` 中的测试。`pnpm test` 运行两组；`pnpm test --project unit` 只运行单元测试，不需要 Docker。测什么写在哪一组，见下文的「分层」。
- `unit` 与 `integration` 两组继承 `vite.config.ts` 中 `test` 的设置，如 `setupFiles` 与下一条的两项检查：Vitest 5 的内联项目默认继承，不写 `extends: true`。
- `test.expect.requireAssertions` 让没有执行任何 `expect` 的用例失败，`node:assert` 的断言不计入；`test.allowOnly: false` 让 `.only` 在本地与 CI 都报错。
- 请求测试就是 Nest 文档所说的端到端测试，不用其中的 `.e2e-spec` 后缀：typescript-starter 用这个后缀把端到端测试分开运行，另有只收集 `*.e2e-spec.ts` 的 `vitest.config.e2e.ts` 与 `test:e2e` 脚本；这里两类测试一起运行，用 `test/` 目录区分。Vitest 默认也不收集 `*.e2e-spec.ts`。组名用 `integration`，不用 `e2e`：这一组还有不经应用、直接测数据库的测试，如 `database-reset.test.ts`；Vitest 文档也把连接真实数据库的测试称为集成测试；端到端这个名字留给在真实端口上运行构建产物或浏览器的测试。
- 请求测试从 `test/helpers/test-app.ts` 导入用 `test.extend()` 构建的 `test`。夹具有 `app`、`db`、`logs`、`database` 与 `testDatabase`，以及各文件可以覆盖的 `environment`、`controllers` 与 `template`；除 `logs` 外都是文件作用域。`db` 是应用注入的数据库，用来在用例中准备与查询数据。每个用例开始前，自动夹具 `resetDatabase` 清理测试库，见下文的「数据隔离」。应用的配置只来自 `database` 与 `environment`（默认为空），以及 `defaultEnvironment` 中的默认值：随机生成的 `JWT_SECRET`、按测试的哈希参数计算的 `ADMIN_PASSWORD_HASH`，不读 `process.env`，与 `main.ts` 同样经 `validateEnv()` 校验；`controllers` 中只供测试的控制器一同注册。应用与 `main.ts` 走同一套设置，只是不监听端口，用 `app.inject()` 发请求。
- 日志写进文件作用域的 `logCapture`。`logs` 是用例作用域的夹具，依赖 `app`；`logs.lines` 从本用例准备 `logs` 时起记录，不含应用初始化时的日志，每条解析为一个对象，`logs.requestUrls` 列出其中出现的 `req.url`。应用初始化时写出的日志在 `logCapture.lines` 中：

  ```ts
  import { expect } from "vite-plus/test";

  import { test } from "./helpers/test-app.ts";

  test.override("environment", { LOG_LEVEL: "debug" });

  test("请求 /api/missing 记录请求日志", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/api/missing" });
    const traceId = response.headers["x-trace-id"];
    expect(logs.lines.find((line) => line.traceId === traceId)).toMatchObject({
      res: { statusCode: 404 },
    });
  });
  ```

- 测试输出：只显示失败用例的输出，给出诊断所需的证据，不用加调试代码重跑。
  - `logCapture` 收下每条日志时，同时把它交给 `console.log`。`vite.config.ts` 中 `test.silent` 设为 `"passed-only"`，Vitest 只显示失败用例的 console 输出，列在该用例名下，包括应用初始化、`beforeEach` 与 `afterEach` 中写出的日志。断言只说明结果不符，500 这类错误的异常与堆栈在日志中。
  - `"passed-only"` 对全部测试生效：通过的用例中写的 `console.log` 也不显示，调试时加 `--silent=false`；重试后通过的用例不显示失败那次的输出；有用例失败的文件还会显示文件级的输出，如关闭应用时的日志。
  - 不配置 `test.reporters`：Vitest 在 AI 编程代理中运行时自动改用只报告失败用例的 `minimal` 报告器，在 GitHub Actions 中另加 `github-actions` 报告器；配置了 `reporters` 就不再按环境选择。
  - 断言状态码时把响应体作为第二个参数传入，如 `expect(response.statusCode, response.body).toBe(200)`，失败时一并显示响应体中的错误细节：控制器抛出的 400 这类异常，请求日志只记状态码。

- 测试文件在模块顶层用 `test.override()` 改 `environment`、`controllers` 或 `template`；Vitest 不允许在 `describe` 中覆盖文件作用域的夹具。文件另需文件作用域的资源时，在模块顶层基于导入的 `test` 再 `extend()`，如 `database-stall.test.ts` 的 TCP 代理。分组用 `vite-plus/test` 的 `describe`，参数化用 `test.for`，它同时提供参数与夹具。
- 文件中的用例共用一个应用与一个数据库，按顺序执行，不用 `test.concurrent`：`logs` 按写出的先后截取日志，Vitest 也按当前执行的用例归属 console 输出，并发时会混入其他用例的日志，失败报告也可能把日志列在别的用例名下。全部结束后按夹具依赖的逆序清理：先关闭应用，再删除数据库。应用设置或初始化失败时，`app` 夹具先关闭应用再抛出错误：夹具抛错时 Vitest 不执行它登记的 `onCleanup()`。
- 用例中的 spy 用 `using` 声明（`using spy = vi.spyOn(...)`），离开所在的块时自动还原；夹具中创建的 spy 在 `onCleanup()` 中还原。文件中的用例共用一个应用，没有还原的 spy 会留给后面的用例。不开 Vitest 的 `restoreMocks`：它在每个用例之前还原全部 spy，文件作用域夹具中的 spy 从第二个用例起就失效。
- 每个文件只有一个应用：nestjs-pino 在模块级只保留一个 pino-http 实例，同一进程里的第二个应用仍把请求日志写进第一个应用的 `logCapture`；靠 Vitest 默认的按文件隔离，不同文件的应用才不会串用，所以不要设置 `isolate: false`。
- oxlint 的 Vitest 插件对全部 `*.test.ts` 开启。请求测试从 `test/helpers/test-app.ts` 导入扩展后的 `test`，插件不能跨模块追踪，认不出其中的测试调用：用例中的 `expect` 会被误报为 `no-standalone-expect`，所以 `test/` 中关掉这条规则；聚焦、禁用、重复的用例标题、无断言与条件断言在 `test/` 中也查不出，其中 `.only` 与没有断言的用例由上面两项运行时检查拦住。不依赖识别测试调用的规则在 `test/` 中照常生效，如漏写匹配器、`expect.poll()` 没有 `await`、`vi.mock()` 不在模块顶层。
- 请求测试的数据库由 `integration` 组的全局准备 `test/helpers/global-setup.ts` 提供：它用 testcontainers 启动一个 PostgreSQL 15 容器（应用支持的最低版本，测试中用到更高版本才有的特性时报错），执行迁移得到模板库 `app_template`。每个测试文件的 `testDatabase` 夹具用 `test/helpers/test-database.ts` 的 `createTestDatabase()` 从模板库复制一个新库，`database` 是连接它的 `DATABASE_*` 变量；应用连接这个库。文件结束时先关闭应用，再关闭清理用的连接并删除库。删除不加 `FORCE`：测试打开的连接没有关闭时，删除等待约 5 秒后失败，没关闭的连接由此暴露。
  - 在模块顶层写 `test.override("template", "template1")` 时复制空库，应用启动之前要在夹具中先执行迁移，否则启动失败，见 `database-privileges.test.ts`。用例另需一个库时，调用 `test/helpers/test-database.ts` 的 `createTestDatabase()`；要断言应用启动失败时，不用 `app` 夹具，调用 `test-app.ts` 的 `createTestApp()`，见 `migrations.test.ts`。
  - testcontainers 解析出的容器主机是回环地址时（Docker 在本机），PostgreSQL 容器的端口只绑定 127.0.0.1，不向局域网暴露测试库的固定密码。容器关闭了 `fsync` 等持久化设置以加快速度。全部测试结束后容器停止；测试进程异常退出时，由 testcontainers 启动的 Ryuk 容器清理。
  - 要模拟网络中断，让应用经 `test/helpers/tcp-proxy.ts` 的 TCP 代理连接数据库：`blackhole` 设为 `true` 时数据有去无回，查询既不返回也不报错。`database-stall.test.ts` 在模块顶层扩展文件作用域的 `proxy` 夹具，再用它的端口覆盖 `environment`。
  - 本地与 CI 都由 testcontainers 启动数据库，不连接环境提供的数据库（如 GitLab CI 的 `services`）：测试会建库、删库、终止连接，变量指错时波及共用的库，PostgreSQL 的版本也要在两处维护。不用 PGlite：它在进程内运行，只有一个连接，验证不了多个连接之间的咨询锁、连接被数据库终止后的恢复与网络中断。
  - 全局准备按 `integration` 组解析后的 `maxWorkers` 设置容器的 `max_connections`：每个工作进程同时只运行一个测试文件，文件最多占用应用连接池的 `DATABASE_POOL_MAX` 个连接、清理用的 `RESET_POOL_MAX` 个连接，加上用例与夹具直接开的连接，见 `global-setup.ts` 的 `maxConnections()`。用例要同时另开更多连接时，同步改这个函数；连接不够时新连接报 `too many clients already`。上限不低于 PostgreSQL 的默认值 100：共享锁表的大小与它成正比，迁移与清理都在一个事务中锁住全部表与索引，上限过低时表多的库报 `out of shared memory`。
- 数据隔离：每个用例开始前，自动夹具 `resetDatabase` 清理本文件的测试库，用例从空的业务表开始。自动夹具早于所有 `beforeEach` 执行；它依赖 `app`，应用先初始化（如创建初始管理员）再清理，每个用例的起点相同。清理的是表中的数据，应用内存中的状态（如缓存）不随之重置。约定：
  - 用例不依赖其他用例写入的数据，也不依赖 id 的具体值：序列不重置，用插入返回的行定位数据。
  - 准备数据放在 `beforeEach` 或用例中：`beforeAll` 写入的数据在第一个用例开始前就被清理。各用例共用的基础数据由迁移写入，所在的表加进 `PRESERVED_TABLES`，测试不修改它们。
  - 业务表放在 `public` 以外的模式中时，把模式加进 `APP_SCHEMAS`，名字按 SQL 的写法，含大写字母的加双引号。
  - 后台工作（如定时任务）在测试中关掉。测它的用例显式触发，并在用例结束前等到写入完成，否则写入可能在下一个用例的清理之后才完成，留给下一个用例。
- 测试数据由 `test/factories/` 中的函数创建，每个实体一个文件，写成 `create<实体>(db, overrides?)`，如 `users.ts` 的 `createUser()`：参数类型取表的 `$inferInsert`，默认值让每次创建的行都合法、不冲突（如不重复的用户名），用 `insert().values().returning()` 写入并返回这一行。外键由调用方显式传入，工厂不自动创建被引用的行。不用工厂库：`drizzle-seed` 用于可重现的批量伪随机数据。
- 登录：`test/helpers/auth.ts` 的 `signIn(app, username, password)` 经令牌接口登录，返回签发的令牌，`bearer(accessToken)` 返回带访问令牌的请求头，`me(app, accessToken)` 带访问令牌请求 `GET /api/me`；`createUser()` 创建的用户密码为 `TEST_PASSWORD`。`app` 夹具把认证库的 `PasswordHasher` 换成 `test/helpers/password-hasher.ts` 中 `logN: 10` 的 `testPasswordHasher`，同 Nest 文档 Authentication 的「Testing」：默认参数下每次计算哈希约 128 MiB 内存、几百毫秒。工厂也用它计算密码哈希，用例登录时不必重新计算。
- 清理的做法：`createTestDatabase()` 返回的 `reset()` 在一个事务中把 `APP_SCHEMAS`（默认只有 `public`）中的普通表与分区的叶子表逐表 `DELETE`，表结构、序列、迁移记录（在 `drizzle` 模式中）与 `PRESERVED_TABLES` 中的表不变。删除前把本事务的 `session_replication_role` 设为 `replica`：外键检查与普通触发器不执行，删除不必按外键排序；设为 `ENABLE ALWAYS` 或 `ENABLE REPLICA` 的触发器照常执行。
  - 清理是 `createTestDatabase()` 返回的对象的方法，只有测试建的库能清理。
  - 设置 `session_replication_role` 要求有权设置这个参数的角色，如超级用户；testcontainers 的默认账号就是超级用户。
  - 清理范围在全局准备中检查一次：模板库迁移完成后，`checkResetScope()` 检查 `APP_SCHEMAS` 中的模式都存在、`PRESERVED_TABLES` 中的都是已有的表，不清理的表（排除清单中的表、`APP_SCHEMAS` 以外的表）没有外键引用要清理的表：`replica` 下外键检查不执行，删除后会留下悬空的引用。不通过时全部测试不运行。每个用例清理时不重复检查，用例运行中自己建的表不在检查之内。
  - 清理失败时一行也不删，用例失败，消息带库名与原因。
  - 不用 `TRUNCATE`：它给每张表换新的数据文件，有没有数据耗时都随表数增长。在模板的测试容器设置下实测 500 张空表：`TRUNCATE` 约 1 秒，逐表 `DELETE` 约 21 毫秒；新连接上的第一次清理约 250 毫秒，清理用的连接在文件中复用。
  - 不在每个用例中开事务再回滚（Vitest 文档的「Database Transaction per Test」）：这个做法要求测试与被测代码用同一个能开事务的对象，应用的查询却走自己的连接池。照搬时，驱动的连接池拒绝在自己的 `transaction()` 回调中被使用（`txGuard`），用例与应用的查询都报错。用 `AsyncLocalStorage` 加代理把应用的查询转到用例的事务上能跑通，但与生产的行为不同：一条语句出错后，同一用例中之后的查询都报 `current transaction is aborted`；事务从不提交，提交时才检查的约束测不到；所有请求共用一条连接，锁与并发测不到；整个用例中 `now()` 不变；事务对象没有 `$client`、`batch()` 等成员，应用开的事务变成保存点，隔离级别被忽略。
  - 不为每个用例复制一个库：每次都要重新初始化应用。
  - 不重置序列：用例不依赖 id 的具体值，就不必重置。重置要对每个序列执行 `ALTER SEQUENCE … RESTART`，100 张表时清理约需 49 毫秒。
- 请求测试需要 Docker。testcontainers 按 `DOCKER_HOST` 等环境变量找到 Docker，并推断测试进程连接容器端口用的主机；推断出的主机连不到容器时，用 `TESTCONTAINERS_HOST_OVERRIDE` 指定，见 testcontainers 文档的 [Configuration](https://node.testcontainers.org/configuration/)。例如 GitLab Runner 把 Docker-in-Docker 服务的 unix 套接字挂载进作业容器时，推断出的主机连不到这个服务，全局准备报 `Failed to connect to Reaper`；把 `TESTCONTAINERS_HOST_OVERRIDE` 设为该服务的别名（如 `docker`）后测试通过。这时主机不是回环地址，容器端口发布在 Docker-in-Docker 服务的网卡上，不在 Runner 主机的网卡上。
- NestJS 的 `CapturingLogger` 收不到 pino 写出的日志，断言日志用 `logs`。

### 分层

| 组            | 测什么                                                                              | 怎样组装                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `unit`        | 纯逻辑：函数与类的方法由输入得到的返回值与抛出的错误，如 `app-context.test.ts`      | 直接调用函数或构造被测对象，依赖由参数传入；可以模拟时钟与随机数                                                                        |
| `integration` | 经过真实组件才看得到的行为：路由与中间件的接线、SQL、请求的校验、响应的序列化、配置 | 请求测试经 `test/helpers/test-app.ts` 的夹具组装真实的 `AppModule`，连接真实的 PostgreSQL，只替换外部网络服务，见下文的「替换外部服务」 |

- 单元测试默认直接构造被测对象。被测的是依赖注入本身时用 `@nestjs/testing` 的 `Test.createTestingModule()`，如动态模块的选项变成了哪些 provider、作用域 provider 怎样解析。不用测试模块加模拟的依赖去测服务的编排或控制器的转发，即 Nest 文档「Testing」中 `CatsController` 单元测试的写法：模拟的依赖只复述了实现的调用，路由、校验、序列化与 SQL 都没有经过。这类行为写请求测试。
- `test/` 中只有 `test/helpers/` 能导入 `@nestjs/testing`（oxlint 的 `no-restricted-imports`），用例经夹具组装应用。用例自己组装的应用不连接本文件的测试库，用例之前不清理数据，日志也不写进 `logCapture`。
- 一件事两组都能测时，按以下顺序判断：
  1. 单元测试要模拟 SQL、接线、校验、序列化或配置这些真实行为才能测的，写请求测试。
  2. 纯逻辑的情况多时，逐个情况写单元测试（如 `env.validation.test.ts` 逐个覆盖环境变量的取值），请求测试只证明接线。
  3. 每个事实只在一组中断言：同一结论在两组各测一遍，改动时要改两处。
  4. 速度很少是决定因素：请求测试的文件共用一个应用与一个测试库，用例之间只清理数据。
- 修缺陷时，回归测试写在缺陷所在的组：先写一个复现缺陷而失败的用例，再修复，见 Vitest 文档「Testing in Practice」的「Fixing Bugs with Tests」。
- 评审测试时检查以下几点，依据 Vitest 文档「Writing Tests with AI」的「Reviewing AI-Generated Tests」：
  - 断言是否有意义：断言具体的值，不只是 `toBeDefined()` 这类几乎总能通过的断言，也不断言模拟对象本身。
  - 测的是行为还是实现：内部实现改了而结果不变时，用例不应失败；不断言内部方法的调用次数与顺序。
  - 有没有覆盖边界情况：空输入、`null` 与 `undefined`、边界值、失败的路径。
  - 同一事实是否已在另一组断言过。
- 模拟模块时，`vi.mock()` 与 `vi.doMock()` 的模块写成 `import('…')`（oxlint 的 `vitest/prefer-import-in-mock`），路径与工厂返回的导出的类型由类型检查核对。写成字符串时，路径写错，模拟不生效，用例用的是真实的模块。Vitest 文档「Writing Tests with AI」也说 `import()` 的写法在类型安全与重构上更可取。

### 替换外部服务

- 请求测试中，数据库、事务、请求处理与依赖注入都用真实的实现，只替换访问外部网络服务的部分，如发邮件、调用第三方接口：它们在测试中不可控，或有撤不回的副作用。数据库不替换：替换后 SQL、约束、事务与锁都测不到。Vitest 文档「Testing in Practice」的「When to Mock」建议为了速度模拟数据库调用，这里不采用，见上文判断顺序的第 4 条。
- 替换网络边界上最窄的一层，如第三方接口的客户端，不替换调用它的服务：服务的逻辑照常执行，仍在测试之中。
- 用 `overrideProvider()` 替换 provider，同 Nest 文档「Testing」的端到端测试。`app` 夹具替换日志参数（`PARAMS_PROVIDER_TOKEN`）就是这样做的。要替换的 provider 出现时，给 `test/helpers/test-app.ts` 加一个文件作用域的夹具列出替换项，由 `app` 夹具在 `compile()` 之前逐个替换，测试文件在模块顶层用 `test.override()` 设置。

## 工具链约定

### Vite+ 依赖与配置

- Vite+ 内置 Vite、Rolldown、tsdown、Vitest、Oxlint、Oxfmt、tsrs 与 oxc-node，这些组件随 `vite-plus` 整体升级。不要单独安装 `vite`、`vitest`、`oxlint`、`oxfmt` 或 `typescript`。
- `vite-plus` 与 `tsrs` 在 `devDependencies` 中写作 `"catalog:"`，版本由 `pnpm-workspace.yaml` 的 `catalog` 提供。
- 代码从 `vite-plus`、`vite-plus/test` 导入，不直接从 `vite`、`vitest` 导入。`vite.config.ts` 中的 `vite-plus/prefer-vite-plus-imports` 规则会报错拦截。
- 格式化时按 Oxfmt 的默认分组排序导入：Node.js 内置模块、依赖、`#/` 开头的路径、相对路径，组间空一行。只有副作用的导入不参与排序，在导入语句中的位置不变，`main.ts` 最先导入的 `zod-locale.ts` 因此保持在最前。`vp check` 报告顺序不对的导入，`vp check --fix` 重新排序。
- `pnpm-workspace.yaml` 的 `vite@*` 覆盖把所有 `vite` 依赖（包括插件声明的 peer 依赖）解析到 Vite+ 内核 `@voidzero-dev/vite-plus-core`，只保留一份 Vite。去掉它，插件会另装一份上游 Vite，与 `vp` 加载的不是同一个模块实例，跨副本的 `instanceof` 判断会失效。
- 引入带非可选 `vitest` peer 依赖的包（如 `@vitest/coverage-v8`）或使用浏览器测试模式时，在 `devDependencies` 中声明 `vitest`，并在 `pnpm-workspace.yaml` 的 `overrides` 中加 `vitest@*`，固定为 Vite+ 内置的版本。
- 不开启 `pack.exports`：它会在构建时改写 `package.json`。
- 打包时 `dependencies` 与 `peerDependencies` 中的包保持外部引用，代码导入其他来自 `node_modules` 的包时 `vp pack` 报错（`pack.deps.onlyBundle` 设为空列表），如只声明在 `devDependencies` 中的包。tsdown 默认把这样的包打进产物，构建照常成功，只输出一条提示，声明放错了容易被忽略。生产代码要用的包，用 `pnpm add` 加进 `dependencies`。

### pnpm 设置

- 依赖的安装脚本只在 `pnpm-workspace.yaml` 的 `allowBuilds` 中列为 `true` 时执行。testcontainers 引入的 `ssh2`、`cpu-features`、`protobufjs` 列为 `false`，理由写在该文件的注释中。新加的依赖带安装脚本、又没有列出时，`pnpm install` 报 `ERR_PNPM_IGNORED_BUILDS` 并失败，查明脚本的作用后在 `allowBuilds` 中加上它。
- `trustPolicy: no-downgrade`：依赖某个版本的可信度证据弱于比它早发布的正式版时（如以前的版本带来源证明，这个版本没有），pnpm 拒绝安装它，理由写在 `pnpm-workspace.yaml` 的注释中。范围依赖改选范围内其他的版本；没有别的版本可选时（如精确依赖）安装失败，报 `High-risk trust downgrade`，查明是维护者正常发布的版本后，在 `trustPolicyExclude` 中按版本放行。
- `skills.dirs: []` 不链接依赖附带的 AI 代理 skill（如 drizzle-kit 附带的）：skill 的内容会成为 AI 编程代理的指令，批准一次就对该包以后的所有版本生效。需要时删掉这一项或列出要链接到的目录，再用 `pnpm approve` 批准要用的包。

### TypeScript

- 类型检查由 Vite+ 内置的 tsrs（TypeScript 7.1 的 Rust 移植）完成，`vp check` 在 lint 的同时报告类型错误。
- 另装与 Vite+ 内置版本相同的 `tsrs`，供编辑器语言服务使用，路径为 `node_modules/tsrs/tsdk`。
- 不安装 `typescript` 包：类型检查与编辑器语言服务都由 tsrs 提供。不使用 Nest CLI。
- `verbatimModuleSyntax` 已开启：只作类型使用的导入必须写成 `import type`。
- `exactOptionalPropertyTypes` 已开启，`tsc --init` 生成的配置也开启它：可选属性 `name?: string` 可以不写，但不能显式写成 `undefined`。按 `{ ...默认值, ...选项 }` 合并时，值为 `undefined` 的属性照样覆盖默认值；开启后，给 `name?: string` 传 `undefined` 在传入处就报类型错误。值可能是 `undefined` 时，有值才写这个属性，如 `...(name === undefined ? {} : { name })`；属性本来就要接受 `undefined` 时，声明为 `name?: string | undefined`。
- 导入项目中的文件写源文件的真实后缀 `.ts`（`allowImportingTsExtensions`），`#/` 开头的路径与 `import type` 也一样，与 Node.js 直接运行 TypeScript 时的要求一致；oxlint 的 `import/extensions` 报错拦截其他写法。
- NestJS 使用旧式的实验装饰器：TC39 标准装饰器不支持参数装饰器，`@Inject()`、`@Body()` 都写不出来。所以开启 `experimentalDecorators` 与 `emitDecoratorMetadata`，后者生成依赖注入所需的参数类型元数据，关闭后注入的服务是 `undefined`。`reflect-metadata` 由 `@nestjs/core` 导入，入口不必再导入。
- lint 有警告时检查也失败（`lint.options.denyWarnings`）：`vp check` 默认遇到警告照样以 0 退出。oxlint 的正确性类规则默认只报警告，设为错误，与逐条开启的规则同级。另外开启 ESLint 与 import 插件的 recommended、typescript-eslint 的 `strict-type-checked` 与 `stylistic-type-checked` 中不属于正确性类的规则；不开 oxlint 中属于 nursery 类的规则，它们不受语义化版本约束。与预设不同的选项及原因写在 `vite.config.ts` 的注释中。个别调用处的例外不关闭整条规则，在该行之前写 `// oxlint-disable-next-line <规则> -- <原因>`，如 `main.ts` 中传给 `NestFactory.create()` 的选项。
- 测试文件不查 `typescript/no-unsafe-assignment`：Vitest 的非对称匹配器（如 `expect.any()`、`expect.objectContaining()`）返回 `any`，用作对象属性值时触发这条规则。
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

- **Drizzle：** `drizzle-orm` 与 `drizzle-kit` 一起升级到同一版本：迁移文件由 drizzle-kit 生成，由 drizzle-orm 的迁移器执行。升级后运行全部测试：驱动是内部包，启动时的迁移检查用到迁移器的内部函数与迁移记录表，都没有兼容承诺；`test/migrations.test.ts` 覆盖这项检查。
