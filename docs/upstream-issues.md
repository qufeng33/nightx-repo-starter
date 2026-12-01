# 上游问题

模板依赖的上游缺陷与限制：模板为它们做了规避或写了约定，或者后续阶段计划规避。生成的项目复制模板之后不再更新，上游修复了它也不知道，所以模板中只写约定与原因，不写上游问题的链接与状态，跟踪集中在本文件。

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

## Vite+ 1.8.0（2026-12-01 核对）

### 内置的 tsdown 生成类型声明要用 `typescript` 包，TypeScript 7.0 不支持

- **跟踪：** 没有 issue。TypeScript 7.0.2 的 `typescript` 包根导出只有版本信息，编译器接口只以实验性的 `unstable/*` 子路径提供；7.1 仍是 beta。
- **现象：** Vite+ 1.8.0 内置的 tsdown 0.23.4 生成类型声明时，未开启 `isolatedDeclarations` 就要求安装 `typescript` 包，并提示尚不支持 7.0。
- **模板：** monorepo。不安装 `typescript` 包；README「TypeScript」一节要求输出类型声明的库开启 `isolatedDeclarations`，声明由 Oxc 生成。
- **修复后：** tsdown 能用 TypeScript 7 的 `typescript` 包生成声明后，重新决定是否安装 `typescript` 包、是否仍要求库开启 `isolatedDeclarations`，同步 monorepo 的 README。
- **复查：** 升级 vite-plus 时，以及 TypeScript 7.1 正式发布时。

## oRPC 2.0.0-beta.53（2026-12-01 核对）

### beta 期间仍有破坏性变更

- **跟踪：** [发布说明](https://github.com/middleapi/orpc/releases)。
- **现象：** 2.0 尚无正式版的发布时间，beta.52、beta.53 仍包含破坏性变更。
- **模板：** monorepo，2.2 阶段（未实施）。计划：所有 `@orpc/*` 包锁定同一个精确版本；升级时读两个版本之间的发布说明，并重跑契约到前端调用的冒烟测试。
- **修复后：** 2.0 正式发布后改为跟随正式版，删除本条。

## drizzle-orm 1.0.0-rc.6（2026-12-01 核对）

### 事务结束后，留下的 `tx` 仍能执行查询

- **跟踪：** [drizzle-team/drizzle-orm#6083](https://github.com/drizzle-team/drizzle-orm/issues/6083)（OPEN）。修复的拉取请求 [drizzle-team/drizzle-orm#6084](https://github.com/drizzle-team/drizzle-orm/pull/6084)（OPEN）只改 node-postgres，不覆盖 `drizzle-orm/postgres`。
- **现象：** 把 `tx` 保存到回调之外，事务结束后再用它查询仍然成功（2026-12-01 用 `drizzle-orm/postgres` 实测）。查询发到已归还连接池的那条连接上，不在原事务中；这条连接可能已借给别的请求，查询会混进那个请求的事务（据源码推断，未实测）。类型检查不阻止这种写法。
- **模板：** nest，审计表任务（未实施）。计划：README 约定 `tx` 只在 `db.transaction()` 的回调中使用，不存入字段、闭包或上下文，也不从回调返回。
- **修复后：** 事务结束后使用 `tx` 会报错时，删掉这条约定。

### 事务连接断开后，连接池的连接要等事务回调结束才归还

- **跟踪：** [drizzle-team/drizzle-orm#6701](https://github.com/drizzle-team/drizzle-orm/issues/6701)（OPEN）。issue 针对 node-postgres，`drizzle-orm/postgres` 同样如此：连接池只在 `withTx` 的 `finally` 中归还事务的连接（v1.0.0-rc.6 的 `postgres/src/pool.ts` 第 917–935 行），不随连接关闭提前结束事务。
- **现象：** 事务回调中等待外部操作时，即使 PostgreSQL 已终止这条连接，事务也不结束，连接一直占着连接池，直到回调返回。2026-12-01 实测：`max: 1` 的连接池，连接被终止后第二个查询等到取连接超时；回调返回后，事务以 `connection is closed` 失败，连接才离开连接池。
- **模板：** nest，审计表任务（未实施）。计划：README 约定事务回调中只做数据库操作，外部调用放在事务之前或之后；测试覆盖事务中途连接被终止的情况。
- **修复后：** 改写这条约定的理由与对应的测试。

### 关系查询的过滤条件写裸值时出错

- **跟踪：** [drizzle-team/drizzle-orm#6638](https://github.com/drizzle-team/drizzle-orm/issues/6638)、[drizzle-team/drizzle-orm#6180](https://github.com/drizzle-team/drizzle-orm/issues/6180)、[drizzle-team/drizzle-orm#5418](https://github.com/drizzle-team/drizzle-orm/issues/5418)（均 OPEN）。
- **现象：**
  - 裸 `Date` 条件被静默丢弃，查询没有 `WHERE`（#6638）；
  - 值为 `undefined` 的字段在运行时报错，类型检查允许这种写法（#6180）；
  - `{ field: null }` 在运行时报错（#5418）。
- **模板：** nest，审计表任务（未实施）。计划：README 约定关系查询的过滤条件一律写操作符，如 `{ eq: value }`、`{ isNull: true }`；动态条件先剔除值为 `undefined` 的字段。
- **修复后：** 三个 issue 都修复后，删掉这条约定。
