# 上游问题

模板依赖的上游缺陷与限制：模板为它们做了规避或写了约定，或者后续阶段计划规避。生成器仓库自己的代码为上游问题做的规避也记在这里，「模板」一项写明不影响模板与受影响的文件。生成的项目复制模板之后不再更新，上游修复了它也不知道，所以模板中只写约定与原因，不写上游问题的链接与状态，跟踪集中在本文件。

## 使用

- 升级依赖时，包括 Renovate 开的拉取请求，复查该依赖一节的每一条：核对 issue 的状态，读两个版本之间的发布说明。复查后更新节标题中的版本与核对日期。
- 改动条目中列出的规避代码或说明之前，先读对应的条目。
- 上游修复后，先按「修复后」修改模板，再删除条目。
- 只收上游修复或变化后模板必须跟着改的问题，以及后续阶段计划规避的问题；修复后模板不用改的不收。新条目要附可核对的依据：issue 或拉取请求的链接、对应标签的源码位置，或实测日期。

每条写四项，复查时机不是「升级该依赖」时另加「复查」：

- **跟踪：** issue 或拉取请求的链接与状态；没有 issue 时写依据。
- **现象：** 上游的行为。
- **模板：** 受影响的模板，规避、约定或说明在模板中的位置；后续阶段的条目写明阶段与计划。
- **修复后：** 模板要改什么。

## Vite+ 1.10.0（2026-12-11 核对）

### 内置的 tsdown 生成类型声明要用 `typescript` 包，TypeScript 7.0 不支持

- **跟踪：** 没有 issue。TypeScript 7.0.2 的 `typescript` 包根导出只有版本信息，编译器接口只以实验性的 `unstable/*` 子路径提供；2026-12-11 核对，7.1 仍是 rc。Vite+ 1.10.0 的[打包文档](https://github.com/voidzero-dev/vite-plus/blob/v1.10.0/docs/guide/pack.md)：项目不装 `typescript` 时，`vp pack` 用内置的 tsrs 生成声明，标为实验性。内置的 tsdown 0.23.9 的 `dts.generator` 说明：tsgo 生成器是实验性的，TypeScript 7.0 只能经已弃用的命令行后端使用它。
- **现象：** 不装 `typescript` 包时，未开启 `isolatedDeclarations` 的库只能用实验性的 tsrs 生成声明；装 TypeScript 7.0 的 `typescript` 包也没有稳定的生成器可用。
- **模板：** monorepo。不安装 `typescript` 包；README「TypeScript」一节要求输出类型声明的库开启 `isolatedDeclarations`，声明由 Oxc 生成。
- **修复后：** tsrs 生成声明不再是实验性的，或 tsdown 能用 TypeScript 7 正式版的 `typescript` 包生成声明后，重新决定是否安装 `typescript` 包、是否仍要求库开启 `isolatedDeclarations`，同步 monorepo 的 README。
- **复查：** 升级 vite-plus 时，以及 TypeScript 7.1 正式发布时。

### oxlint 的 Vitest 插件认不出从本地模块导入或在一个表达式中连续扩展得到的 `test`

- **跟踪：** [oxc-project/oxc#26675](https://github.com/oxc-project/oxc/issues/26675)（OPEN）；自定义测试函数的设置 `vitestImports` 见 [oxc-project/oxc#22323](https://github.com/oxc-project/oxc/issues/22323)（OPEN）。2026-12-02 在 oxlint 1.94.0 实测：同一文件中每次 `extend()` 都赋给变量时，得到的 `test` 能识别，包括分几步扩展与传入导入的夹具对象；在一个表达式中连续调用的 `extend()` 与从本地模块导入的扩展 `test` 不能识别。`crates/oxc_linter/src/utils/jest.rs` 的 `resolve_extended_vitest_test` 只沿同一文件中变量的初始化回溯。2026-12-11 在 oxlint 1.97.0 复测：nest 的 `test/**/*.test.ts` 去掉覆盖项后，从本地模块导入的扩展 `test` 的用例中仍报 130 处 `no-standalone-expect`。
- **现象：** 这类 `test` 的用例中，合法的 `expect` 被 `vitest/no-standalone-expect` 误报；`no-focused-tests`、`no-disabled-tests`、`no-identical-title`（用例标题）、`expect-expect`、`no-conditional-expect` 漏报。不依赖识别测试调用的规则照常生效，如 `valid-expect`、`require-awaited-expect-poll`、`hoisted-apis-on-top`（2026-12-02 在 1.94.0 实测）。`no-standalone-expect` 的 `additionalTestBlockFunctions` 只能消掉误报，漏报照旧，且 `test.each`、`test.skipIf()()`、`test.concurrent` 等每种写法都要列出，否则仍误报。
- **模板：** nest 的请求测试从 `test/helpers/test-app.ts` 导入扩展后的 `test`；`vite.config.ts` 对全部 `*.test.ts` 开启 Vitest 插件，另用覆盖项对 `test/**/*.test.ts` 关闭 `no-standalone-expect`，README「测试」写明原因与查不出的规则。monorepo 根 `vite.config.ts` 的注释与 README「测试」约定给这类测试文件另加覆盖项，关闭 `no-standalone-expect`。
- **修复后：** nest 删去 `test/**/*.test.ts` 的覆盖项，monorepo 删去另加覆盖项的约定，同步注释与两份 README；再决定是否仍保留 `requireAssertions` 与 `allowOnly: false` 两项运行时检查。

### oxlint 的 `no-standalone-expect` 把 `vi.defineHelper()` 内联回调中的 `expect` 当作独立断言

- **跟踪：** eslint-plugin-vitest 已修复（[vitest-dev/eslint-plugin-vitest#894](https://github.com/vitest-dev/eslint-plugin-vitest/pull/894)，2026-04-29 合并），2026-12-11 在 oxlint 1.97.0 实测仍误报。
- **现象：** `vi.defineHelper((value) => { expect(value).toBe(1); })` 中的 `expect` 被报为 `vitest/no-standalone-expect`；先写函数声明，再把它传给 `vi.defineHelper()`，不报。
- **模板：** 不影响模板。生成器的 `packages/create/test/e2e.test.ts` 中，`expectFailure` 与 `expectSameAsTemplate` 先写成函数声明，再用 `vi.defineHelper()` 包装。
- **修复后：** 改成 Vitest 文档中的内联写法，删去中间的函数声明。

### Vitest 的非对称匹配器返回 `any`

- **跟踪：** [vitest-dev/vitest#7015](https://github.com/vitest-dev/vitest/issues/7015)（CLOSED），维护者说明返回 `any` 是有意的；Vitest 5.1.2 发布包的类型声明仍把 `expect.any()`、`expect.objectContaining()` 等声明为返回 `any`。
- **现象：** 匹配器用作对象属性值时，如 `expect(value).toEqual({ id: expect.any(String) })`，触发 `typescript/no-unsafe-assignment`。
- **模板：** nest 与 monorepo 的 `vite.config.ts` 对测试文件关闭 `typescript/no-unsafe-assignment`，README 写明原因；生成器根目录的 `vite.config.ts` 同样。
- **修复后：** 删掉这项豁免与 README 中的说明。

### oxlint 没有稳定实现 typescript-eslint 严格预设中的 2 条规则

- **跟踪：** 没有 issue。2026-12-11 核对 oxlint 1.97.0 的 `oxlint --rules`：typescript-eslint 8.74.0 的 `strict-type-checked` 中，`no-unnecessary-condition` 与 `prefer-optional-chain` 属于 nursery 类，`prefer-optional-chain` 另有改变运行行为的误报（[oxc-project/oxc#29385](https://github.com/oxc-project/oxc/issues/29385)，OPEN）。
- **现象：** nursery 类的规则不受语义化版本约束，可能误报或在小版本中改变行为。
- **模板：** nest 与 monorepo 的 `vite.config.ts` 不开这 2 条，两份 README 写明不开 nursery 类的规则；生成器根目录的 `vite.config.ts` 同样。
- **修复后：** 移出 nursery 类后开启。

### oxlint 的 `no-unsafe-class-instance-assignment` 报告 Nest 文档中传选项对象的写法

- **跟踪：** 没有 issue。这条规则在 typescript-eslint 8.74.0 的 `strict-type-checked` 中。2026-12-11 实测 oxlint 1.97.0（属于 suspicious 类）与 tsrs 7.1.0-rc.1：规则可用，[oxc-project/oxc#30129](https://github.com/oxc-project/oxc/issues/30129)（CLOSED）的未知规则错误不再出现；nest 模板去掉逐行禁用后报 2 处，`src/app.module.ts` 的 `ClsModule.forRoot({ global: true })`（`ClsModuleOptions` 是类）与 `src/main.ts` 传给 `NestFactory.create()` 的选项（`NestApplicationContextOptions` 是类）。规则没有选项，不能放行指定的类（oxlint 1.97.0 的配置类型把它声明为 `RuleNoConfig`）。
- **现象：** 需要类实例的位置传入结构相同的对象字面量时报错。Nest 与 nestjs-cls 把选项类型声明为类，文档的写法是传对象字面量。
- **模板：** nest 与 monorepo 的 `vite.config.ts` 开启这条规则；nest 的这两处调用前用 `oxlint-disable-next-line` 逐行禁用，写明原因。生成器根目录的 `vite.config.ts` 同样开启。
- **修复后：** 规则能放行指定的类时，改用放行配置，删掉禁用注释；Nest 与 nestjs-cls 把这些选项改为接口时，直接删掉禁用注释。

## oRPC 2.0.0-beta.53（2026-12-01 核对）

### beta 期间仍有破坏性变更

- **跟踪：** [发布说明](https://github.com/middleapi/orpc/releases)。
- **现象：** 2.0 尚无正式版的发布时间，beta.52、beta.53 仍包含破坏性变更。
- **模板：** monorepo，2.2 阶段（未实施）。计划：所有 `@orpc/*` 包锁定同一个精确版本；升级时读两个版本之间的发布说明，并重跑契约到前端调用的冒烟测试。
- **修复后：** 2.0 正式发布后改为跟随正式版，删除本条。

## drizzle-orm 1.0.0-rc.6（2026-12-01 核对）

### 驱动 `drizzle-orm/postgres` 是 Drizzle 的内部包

- **跟踪：** 没有 issue。驱动源自 `@drizzle-team/postgres`，它的 [README](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/README.md) 写明是内部包、不支持外部使用、破坏性变更可能不预告；Drizzle 文档的 [PostgreSQL 入门](https://orm.drizzle.team/docs/get-started-postgresql)只介绍 node-postgres 与 postgres.js。
- **现象：** 升级 drizzle-orm 时，驱动的行为可能变化而没有说明。
- **模板：** nest。drizzle-orm 写精确版本，升级后运行全部测试；README「数据库」的驱动一条写明这项代价，下一条约定业务代码不直接依赖驱动（`db.$client` 只在 `src/database/` 中使用，`db.execute()` 的结果在调用处转换），换驱动时只改 `src/database/`。
- **修复后：** 驱动有了支持承诺（README 去掉内部包的说明，或入门文档介绍它）时，删掉 README 中的这项代价。

### 驱动不开 TCP keepalive

- **跟踪：** [drizzle-team/drizzle-orm#6714](https://github.com/drizzle-team/drizzle-orm/issues/6714)（OPEN）。
- **现象：** 连接池与单独建立的连接都不开 TCP keepalive，也没有开启它的选项（v1.0.0-rc.6 只有复制连接的 `ReplicationConfig.keepAlive` 调用 `setKeepAlive()`）。防火墙或 NAT 悄悄丢掉的空闲连接，被取出执行查询时要等内核停止重传才失败，Linux 默认至少 15 分钟。
- **模板：** nest。`src/database/database.config.ts` 设 `idleTimeoutMillis: 60_000`，注释与 README「数据库」写明理由。
- **修复后：** 改用驱动的 keepalive 选项，重新决定是否保留 `idleTimeoutMillis`，同步注释与 README。

### 驱动不支持 LISTEN/NOTIFY

- **跟踪：** [drizzle-team/drizzle-orm#6758](https://github.com/drizzle-team/drizzle-orm/issues/6758)（OPEN）。
- **现象：** 驱动丢弃服务器发来的 `NotificationResponse`。
- **模板：** nest。README「数据库」写明驱动不支持 LISTEN/NOTIFY。
- **修复后：** 删掉 README 中的这句。

### 排队等待空闲连接的查询不随 `signal` 取消

- **跟踪：** 没有 issue。v1.0.0-rc.6 的 `postgres/src/pool.ts`：带 `signal` 或 `timeout` 的查询经 `runExclusive()`（第 598 行）先取连接，连接池已满且连接都被独占时进入 `waitForFree()`（第 297 行），它只按 `acquireTimeoutMillis` 超时，不监听 `signal`；`signal` 在取得连接后才由 `postgres/src/connection.ts` 的 `armSignal()`（第 1817 行）检查。2026-12-10 实测：`max: 1` 的连接池，连接被独占 2 秒，排队查询的 `signal` 在 1 秒时中止，查询到 2 秒取得连接时才以中止的原因失败，语句没有执行。
- **现象：** 中止 `signal` 不让排队的查询离开队列，它要等到取得连接或排队超时才结束。
- **模板：** nest。`src/database/database.health.ts` 把 terminus 的 `signal` 传给 `select 1`；README「数据库」的 `/readyz` 一条写明连接都被独占时，检查的排队不随检查取消，最多 30 秒。
- **修复后：** 改写 README 的这一句：排队随检查取消。

### 迁移器不防止并发执行

- **跟踪：** [drizzle-team/drizzle-orm#874](https://github.com/drizzle-team/drizzle-orm/issues/874)（OPEN）。加锁的拉取请求 [drizzle-team/drizzle-orm#6451](https://github.com/drizzle-team/drizzle-orm/pull/6451) 已关闭，未合并。
- **现象：** 同时开始的两次迁移读到同一份已执行清单，各自执行同一批迁移，其中一次因对象已存在而失败。
- **模板：** nest。`src/database/migrations.ts` 的 `runMigrations()` 先在专用连接上取会话级咨询锁，`test/migrations.test.ts` 验证锁被占用时等待；README「数据库」写明锁的作用与部署前提（直连或会话级连接池）。
- **修复后：** 迁移器自带锁后，删掉咨询锁与对应的测试，改写 README 中迁移的说明。

### 没有检查待执行迁移的公开接口

- **跟踪：** 没有 issue。2026-12-10 按 v1.0.0-rc.6 核对：`drizzle-orm/postgres/migrator` 只导出 `migrate()`；它读迁移目录用的 `readMigrationFiles()`（`drizzle-orm/migrator`）与判断待执行迁移用的 `getMigrationsToRun()`（`drizzle-orm/migrator.utils`）经 `package.json` 的通配导出 `./*` 才能导入，文档没有介绍；`drizzle-kit check` 只检查本地迁移目录的一致性，不连数据库。
- **现象：** 要在不执行迁移的情况下知道数据库是否落后于代码，只能自己查迁移记录表 `drizzle.__drizzle_migrations`，再用迁移器的这两个内部函数比对。记录表的结构与这两个函数都是迁移器的内部实现，记录表在 1.0 已改过一次（加了 `name` 列）。
- **模板：** nest。`src/database/migrations.ts` 的 `assertMigrationsApplied()` 查记录表，用这两个函数判断，应用启动时有待执行的迁移就失败；`test/migrations.test.ts` 覆盖没有记录表、缺少迁移与多出迁移三种情况。README「升级」要求升级 Drizzle 后运行全部测试。
- **修复后：** 改用公开接口，保留启动时检查的行为与测试。在那之前，升级 drizzle-orm 时核对这两个函数与记录表的结构是否变化。

### 改动已执行的迁移不会被发现

- **跟踪：** [drizzle-team/drizzle-orm#6706](https://github.com/drizzle-team/drizzle-orm/issues/6706)（OPEN）。
- **现象：** 迁移器记下每个迁移的哈希，但判断哪些迁移待执行时只比较名称。改动已执行的迁移文件后，改动不会执行，也不报错。
- **模板：** nest。README「数据库」约定已执行的迁移文件只增不改，并写明这个原因。
- **修复后：** 约定保留，把原因改成迁移器发现改动时的实际行为。

### 全部待执行的迁移在同一个事务中执行

- **跟踪：** [drizzle-team/drizzle-orm#860](https://github.com/drizzle-team/drizzle-orm/issues/860)、[drizzle-team/drizzle-orm#3249](https://github.com/drizzle-team/drizzle-orm/issues/3249)（均 OPEN）。把并发建索引移出事务的拉取请求 [drizzle-team/drizzle-orm#6133](https://github.com/drizzle-team/drizzle-orm/pull/6133) 已关闭，未合并。v1.0.0-rc.6 的 `drizzle-orm/src/up-migrations/pg-program.ts` 把全部待执行的语句交给一次 `atomically`。
- **现象：**
  - 迁移中写了 `CREATE INDEX CONCURRENTLY` 等不能在事务中执行的语句时，迁移失败（SQLSTATE `25001`）。
  - 一个迁移给已有的枚举加值，同批的后一个迁移使用这个值时，迁移失败，报 `unsafe use of new value`。枚举在同一批中新建时不报错（2026-12-01 在 PostgreSQL 18 上实测）。
- **模板：** nest。README「数据库」写明全部待执行迁移在同一个事务中，以及由此而来的两条约束：`CONCURRENTLY` 这类语句不写进迁移；给已有枚举加值与使用新值分两次发布。
- **修复后：** 迁移器能让单个迁移不在事务中执行，或每个迁移各用一个事务时，改写这两条约束。

### 事务结束后，留下的 `tx` 仍能执行查询

- **跟踪：** [drizzle-team/drizzle-orm#6083](https://github.com/drizzle-team/drizzle-orm/issues/6083)（OPEN）。修复的拉取请求 [drizzle-team/drizzle-orm#6084](https://github.com/drizzle-team/drizzle-orm/pull/6084)（OPEN）只改 node-postgres，不覆盖 `drizzle-orm/postgres`。
- **现象：** 把 `tx` 保存到回调之外，事务结束后再用它查询仍然成功（2026-12-01 用 `drizzle-orm/postgres` 实测）。查询发到已归还连接池的那条连接上，不在原事务中；这条连接可能已借给别的请求，查询会混进那个请求的事务（据源码推断，未实测）。类型检查不阻止这种写法。
- **模板：** nest。README「数据库」的事务写法：`tx` 只在 `db.transaction()` 的回调中使用，不存入字段、闭包或请求上下文，也不从回调返回。
- **修复后：** 事务结束后使用 `tx` 会报错时，删掉这条约定。

### 事务连接断开后，连接池的连接要等事务回调结束才归还

- **跟踪：** [drizzle-team/drizzle-orm#6701](https://github.com/drizzle-team/drizzle-orm/issues/6701)（OPEN）。issue 针对 node-postgres，`drizzle-orm/postgres` 同样如此：连接池只在 `withTx` 的 `finally` 中归还事务的连接（v1.0.0-rc.6 的 `postgres/src/pool.ts` 第 917–935 行），不随连接关闭提前结束事务。
- **现象：** 事务回调中等待外部操作时，即使 PostgreSQL 已终止这条连接，事务也不结束，连接一直占着连接池，直到回调返回。2026-12-01 实测：`max: 1` 的连接池，连接被终止后第二个查询等到取连接超时；回调返回后，事务以 `connection is closed` 失败，连接才离开连接池。
- **模板：** nest。README「数据库」的事务写法：回调中只做数据库操作，耗时的外部操作放在事务之前或之后。模板的业务代码没有使用事务，事务中途连接被终止的情况没有测试。
- **修复后：** 改写这条约定的理由。

### 关系查询的过滤条件写裸值时出错

- **跟踪：** [drizzle-team/drizzle-orm#6638](https://github.com/drizzle-team/drizzle-orm/issues/6638)、[drizzle-team/drizzle-orm#6180](https://github.com/drizzle-team/drizzle-orm/issues/6180)、[drizzle-team/drizzle-orm#5418](https://github.com/drizzle-team/drizzle-orm/issues/5418)（均 OPEN）。
- **现象：**
  - 裸 `Date` 条件被静默丢弃，查询没有 `WHERE`（#6638）；
  - 值为 `undefined` 的字段在运行时报错，类型检查允许这种写法（#6180）；
  - `{ field: null }` 在运行时报错（#5418）。
- **模板：** nest。README「数据库」约定关系查询的过滤条件一律写操作符，如 `{ eq: value }`、`{ isNull: true }`；动态条件先去掉值为 `undefined` 的字段。
- **修复后：** 三个 issue 都修复后，删掉这条约定。

## NestJS 12.6.3（2026-12-09 核对）

### 独立应用初始化失败时不返回应用，已打开的连接无从关闭

- **跟踪：** 没有 issue。v12.6.3 与 master（`b60a70f089`，2026-12-08）的 `packages/core/nest-factory.ts` 第 232 行，`createApplicationContext()` 最后 `return context.init()`，在 `ExceptionsZone` 之外；`packages/core/nest-application-context.ts` 第 271–272 行的注释写明初始化失败时「"createApplicationContext()" never returns the context to call it on」。同一文件第 309 行起的 `runShutdownSequence()` 在初始化失败后仍执行关闭钩子、释放已打开的连接池，但只能经应用的 `close()` 或停机信号调用，拿不到应用时调用不到。
- **现象：** 生命周期钩子（如 `onModuleInit()`）出错时，`createApplicationContext()` 拒绝，调用方拿不到应用，无法 `close()`。已创建的 provider 打开的连接池留着，捕获错误后只设退出码的进程要等连接池的空闲时限才退出。
- **模板：** nest。命令不捕获创建应用时的错误，由 `logUncaughtErrors()` 记日志后以退出码 1 结束：README「命令」写明不捕获后只设退出码的原因，`src/commands/application-context.ts` 的 JSDoc 与 `src/cli.ts` 的注释指向它。生成器的 `packages/create/test/e2e.test.ts` 中，`withoutAdmin` 一步以 30 秒的时限确认这时进程立即退出，注释写明原因。
- **修复后：** 改写 README「命令」中不捕获后只设退出码的原因、`application-context.ts` 的 JSDoc 与 e2e 中 `withoutAdmin` 的注释。命令仍不捕获错误，与 `main.ts` 一致。

## @nestjs/authentication 1.0.0（2026-12-05 核对）

### 存储契约测试的用户 id 是 `user-<uuid>`，也不建用户

- **跟踪：** 没有 issue。1.0.0 的 `lib/testing/index.ts` 第 914 行：`const uid = () => \`user-${randomUUID()}\`;`，契约用例直接以它调用存储，不经应用建用户。
- **现象：** 刷新令牌表的 `user_id` 是引用 `users.id` 的 uuid 外键时，契约用例写入的令牌违反类型与外键约束。
- **模板：** nest。`test/auth-store.test.ts` 经一层转换调用存储：去掉 `user-` 前缀，保存令牌前补建这个用户，读出的记录补回前缀；id 不以 `user-` 开头时转换抛出错误，契约用例全部失败。
- **修复后：** 契约测试能由应用建用户、以建出的用户 id 调用存储时，改用它，去掉转换。只能指定用户 id 的生成方式时，只去掉前缀的转换，保存令牌前仍要补建用户。用户 id 的形式变化时，按新形式改转换。

## testcontainers 12.2.2（2026-12-01 核对）

### 不能指定容器端口绑定的宿主地址

- **跟踪：** 没有 issue。12.2.2 的端口映射类型 `PortWithBinding` 只有 `container`、`host` 与 `protocol`（`build/utils/port.d.ts`），没有宿主地址。
- **现象：** 映射的端口由 Docker 按守护进程的默认地址绑定，没有配置时对所有网卡开放。
- **模板：** nest。`test/helpers/global-setup.ts` 的 `LoopbackPostgreSqlContainer` 在 `beforeContainerCreated` 中把端口绑定改为 `127.0.0.1`，只在 testcontainers 解析出的容器主机是回环地址时这样做。
- **修复后：** 改用 testcontainers 的绑定地址选项，删掉这个子类。
