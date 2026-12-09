import { randomUUID } from "node:crypto";

import {
  type ConnectConfig,
  type Connection,
  type Pool,
  connect as connectDriver,
  createPool,
} from "drizzle-orm/postgres";
import { inject } from "vite-plus/test";

import { type DatabaseEnvironment, validateDatabaseEnv } from "#/core/config/env.validation.ts";
import { connectionConfig } from "#/database/database.config.ts";

/** 连接一个数据库的环境变量，值与进程的环境变量一样是字符串。 */
export type DatabaseVariables = Record<keyof DatabaseEnvironment, string>;

declare module "vite-plus/test" {
  interface ProvidedContext {
    /** 全局准备启动的 PostgreSQL。其中的 `DATABASE_NAME` 是建库、删库时连接的库。 */
    databaseServer: DatabaseVariables;
  }
}

/** 全局准备迁移出的模板库。模板库禁止连接：有连接时不能以它为模板建库。 */
export const TEMPLATE_DATABASE = "app_template";

/**
 * 每个用例开始前清理的模式，按存放数据的表所在的模式算。业务表放在别的模式中时，把模式加进来。不要加入迁移记录所在
 * 的 `drizzle` 模式（迁移器的默认值）。名字按 SQL 的写法，含大写字母的加双引号，如 `'"Billing"'`。
 */
export const APP_SCHEMAS: readonly string[] = ["public"];

/**
 * 清理时保留数据的表，按 SQL 的写法写带模式的表名，如 `public.countries`。迁移写入的基础数据所在的表加进来，测试
 * 不修改它们。分区表写父表，各分区一同保留。
 */
export const PRESERVED_TABLES: readonly string[] = [];

/** 清理的范围，默认为 {@link APP_SCHEMAS} 与 {@link PRESERVED_TABLES}。 */
export interface ResetScope {
  schemas?: readonly string[];
  preserved?: readonly string[];
}

/** 每个测试库清理时用的连接数。 */
export const RESET_POOL_MAX = 1;

/**
 * 要清理的表：范围内模式中的普通表与分区的叶子表，不含排除清单中的表与它们的各级分区。范围由同一事务中的
 * `set_config()` 传入：`DO` 不接受绑定参数。
 */
const CLEANED_TABLES = `
  with preserved as (
    select to_regclass(name) as relid
    from jsonb_array_elements_text(current_setting('test_reset.preserved')::jsonb) name
  )
  select c.oid::regclass
  from pg_class c
  where c.relkind = 'r'
    and c.relnamespace in (
      select to_regnamespace(name)
      from jsonb_array_elements_text(current_setting('test_reset.schemas')::jsonb) name
    )
    and not exists (
      select from preserved p
      where p.relid = c.oid or p.relid in (select a.relid from pg_partition_ancestors(c.oid) a)
    )`;

const RESET_STATEMENT = `
do $reset$
declare
  relation regclass;
begin
  -- replica 下外键检查与普通触发器都不执行，删除不必按外键排序；设为 ENABLE ALWAYS 或 ENABLE REPLICA 的触发器
  -- 照常执行。SET LOCAL 只作用到本事务结束，连接回到连接池后不留下这项设置。
  set local session_replication_role = replica;
  for relation in ${CLEANED_TABLES}
  loop
    execute format('delete from only %s', relation);
  end loop;
end
$reset$`;

const CHECK_STATEMENT = `
do $check$
declare
  entry text;
  cleaned regclass[] := array(${CLEANED_TABLES});
  violation record;
begin
  for entry in select jsonb_array_elements_text(current_setting('test_reset.schemas')::jsonb) loop
    if to_regnamespace(entry) is null then
      raise exception 'APP_SCHEMAS 中的模式 % 不存在', entry;
    end if;
  end loop;
  for entry in select jsonb_array_elements_text(current_setting('test_reset.preserved')::jsonb) loop
    if not exists (select from pg_class where oid = to_regclass(entry) and relkind in ('r', 'p')) then
      raise exception 'PRESERVED_TABLES 中的 % 不是已有的表', entry;
    end if;
  end loop;

  -- 清理时外键检查不执行，不清理的表引用要清理的表时，删除后留下悬空的引用。约束的两端都展开为存放数据的表再
  -- 比较：两端都是分区表时，没有一条约束直接连着两端的叶子表。pg_partition_tree() 对普通表不返回行，普通表与
  -- 叶子表由第二段补上。
  with leaves as (
    select c.oid as root, t.relid
    from pg_class c, pg_partition_tree(c.oid) t
    where c.relkind = 'p' and t.isleaf
    union all
    select c.oid, c.oid::regclass from pg_class c where c.relkind = 'r'
  )
  select referencing.relid as referencing, referenced.relid as referenced
  into violation
  from pg_constraint con
  join leaves referencing on referencing.root = con.conrelid
  join leaves referenced on referenced.root = con.confrelid
  where con.contype = 'f'
    and referencing.relid <> all(cleaned)
    and referenced.relid = any(cleaned)
  limit 1;
  if found then
    raise exception '表 % 不清理，却有外键引用要清理的表 %', violation.referencing, violation.referenced
      using hint = '把它所在的模式加进 APP_SCHEMAS，或把被引用的表加进 PRESERVED_TABLES';
  end if;
end
$check$`;

/** 在一个事务中先传入清理范围，再执行 `statement`。 */
async function runInScope(
  pool: Pool,
  statement: string,
  { schemas = APP_SCHEMAS, preserved = PRESERVED_TABLES }: ResetScope,
): Promise<void> {
  await pool.batch([
    pool.query(
      "select set_config('test_reset.schemas', $1, true), set_config('test_reset.preserved', $2, true)",
      [JSON.stringify(schemas), JSON.stringify(preserved)],
    ),
    pool.query(statement),
  ]);
}

/**
 * 检查清理范围与 `database` 的表结构是否相容：范围中的模式都存在，排除清单中的都是已有的表，不清理的表没有外键
 * 引用要清理的表。这些只取决于范围与表结构，{@link TestDatabase.reset} 不重复检查。
 *
 * @throws 不相容时抛出，消息指出第一个问题。
 */
export async function checkResetScope(
  database: DatabaseVariables,
  scope: ResetScope = {},
): Promise<void> {
  const pool = createPool({ ...clientConfig(database), max: 1 });
  try {
    await runInScope(pool, CHECK_STATEMENT, scope);
  } finally {
    await pool.end();
  }
}

/** 连接 `database` 的驱动参数，与 migrate 命令一样经 `validateDatabaseEnv()` 与 `connectionConfig()` 得到。 */
export function clientConfig(database: DatabaseVariables): ConnectConfig {
  return connectionConfig(validateDatabaseEnv(database));
}

/** 打开一条连到 `database` 的连接。用完调用 `end()`。 */
export function connect(database: DatabaseVariables): Promise<Connection> {
  return connectDriver(clientConfig(database));
}

/** 开一条连接执行 `statement`，执行完关闭，返回结果的各行。 */
export async function execute(
  database: DatabaseVariables,
  statement: string,
): Promise<Record<string, unknown>[]> {
  const client = await connect(database);
  try {
    return (await client.query(statement, [], { mode: "object" })).rows;
  } finally {
    await client.end();
  }
}

/** {@link createTestDatabase} 新建的库。 */
export interface TestDatabase {
  /** 连接这个库的环境变量。 */
  database: DatabaseVariables;
  /**
   * 删除建库时给定的范围内各表的数据，表结构、序列的当前值与排除清单中的表不变。在一个事务中执行，失败时一行也
   * 不删，抛出的错误带库名与原因。
   *
   * 删除时把本事务的 `session_replication_role` 设为 `replica`，要求有权设置这个参数的角色，如超级用户；
   * testcontainers 的默认账号就是超级用户。第一次调用时建立连接，之后复用；连接被数据库终止后，下次调用另建连接。
   */
  reset: () => Promise<void>;
  /**
   * 关闭清理用的连接，再删除这个库。删除不加 `FORCE`：仍有连接连着这个库时，PostgreSQL 等待约 5 秒后报错，没有
   * 关闭的连接由此暴露。
   */
  drop: () => Promise<void>;
}

/**
 * 在全局准备启动的 PostgreSQL 中新建一个随机命名的库。
 *
 * @param template 复制的库，默认为执行过迁移的 {@link TEMPLATE_DATABASE}；`template1` 是空库。
 * @param scope 这个库的清理范围，默认为全局准备检查过的 {@link APP_SCHEMAS} 与 {@link PRESERVED_TABLES}。传入
 * 的范围不经 {@link checkResetScope} 检查，供测试清理本身用。
 */
export async function createTestDatabase(
  template = TEMPLATE_DATABASE,
  scope: ResetScope = {},
): Promise<TestDatabase> {
  const server = inject("databaseServer");
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const database = { ...server, DATABASE_NAME: name };
  await execute(server, `create database ${name} template ${template}`);
  const pool = createPool({ ...clientConfig(database), max: RESET_POOL_MAX });
  return {
    database,
    reset: async () => {
      try {
        await runInScope(pool, RESET_STATEMENT, scope);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`清理测试库 ${name} 失败：${reason}`, { cause: error });
      }
    },
    drop: async () => {
      await pool.end();
      await execute(server, `drop database ${name}`);
    },
  };
}
