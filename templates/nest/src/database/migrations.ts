import { Logger } from "@nestjs/common";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { getMigrationsToRun } from "drizzle-orm/migrator.utils";
import { type ConnectConfig, connect, drizzle } from "drizzle-orm/postgres";
import { PgError } from "drizzle-orm/postgres/client";
import { migrate } from "drizzle-orm/postgres/migrator";

/** 迁移文件所在的目录，相对于当前工作目录，同 `drizzle.config.ts` 的 `out`。 */
const MIGRATIONS_FOLDER = "drizzle";

/** 迁移记录表所在的模式与表名，取迁移器的默认值。迁移与启动时的检查都按这里读写。 */
const MIGRATIONS_SCHEMA = "drizzle";
const MIGRATIONS_TABLE = "__drizzle_migrations";

/** 迁移记录表的一行，列同迁移器读取时的 `id, hash, created_at, name`。 */
type MigrationRecord = Parameters<typeof getMigrationsToRun>[0]["dbMigrations"][number];

/**
 * 迁移时持有的会话级咨询锁的键，任取的常量。同一个数据库中，别的咨询锁不要用这个值。
 * 咨询锁按数据库区分，不同数据库的迁移互不等待。
 */
export const MIGRATION_LOCK_KEY = 4_237_510_981;

/**
 * 执行尚未执行的迁移。
 *
 * 先在一条专用连接上取得咨询锁，同一数据库上同时开始的迁移因此依次执行，后执行的发现没有待执行的迁移。
 * Drizzle 的迁移器自己不加锁：它先读出已执行的迁移，再在一个事务中执行其余的，并发时同一个迁移会执行两次。
 * 锁被占用时一直等待，不设时限，等待的上限是发布任务自己的时限。
 * 结束时关闭连接，锁随会话释放，进程中途退出时也一样。持锁的进程卡住或网络中断时，服务器在连接空闲 60 秒后终止
 * 会话，锁随之释放：迁移事务中按 `connectionConfig()` 设置的空闲事务时限，事务外按这条连接设置的空闲会话时限。
 * 锁绑定在数据库会话上，要直连数据库或经会话级的连接池；经 PgBouncer 的事务级连接池时锁不起作用。
 *
 * @throws 连接失败或迁移失败时抛出。迁移失败时，这次执行的迁移在同一个事务中一起回滚。
 */
export async function runMigrations(config: ConnectConfig): Promise<void> {
  const logger = new Logger("Migrations");
  const client = await connect(config);
  try {
    // 连接在事务外空闲超过 60 秒时由服务器终止。迁移器在 BEGIN 之前建表、读取已执行的迁移，COMMIT 之后到关闭连接
    // 之前，连接都在事务外并持有锁，空闲事务时限管不到。只设在这条连接上：连接池中的连接空闲等待复用是常态。
    await client.query("set idle_session_timeout = 60000");
    const { rows } = await client.query(
      "select pg_try_advisory_lock($1) as locked",
      [MIGRATION_LOCK_KEY],
      { mode: "object" },
    );
    if (rows[0]?.locked !== true) {
      logger.log("另一个进程正在迁移，等待它结束");
      await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    }
    await migrate(drizzle({ client }), {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    });
    logger.log("迁移已是最新");
  } finally {
    await client.end();
  }
}

/**
 * 检查 `drizzle/` 中的迁移都已在数据库中执行，有尚未执行的就抛出，错误中列出它们。
 *
 * Drizzle 没有只检查、不执行迁移的公开接口，这里读迁移记录表，用迁移器内部的 `readMigrationFiles()` 与
 * `getMigrationsToRun()` 判断：名称不在记录表中的迁移尚未执行，还没有记录表时全部尚未执行。记录表中多出的迁移不算
 * 错误：滚动更新时，执行过新版本迁移的数据库上，旧版本的实例照样要能启动。只读记录表，应用的账号不需要改动结构的权限。
 *
 * @throws 连接失败、读取记录表失败或有尚未执行的迁移时抛出。
 */
export async function assertMigrationsApplied(config: ConnectConfig): Promise<void> {
  const localMigrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
  const client = await connect(config);
  let dbMigrations: MigrationRecord[] = [];
  try {
    const { rows } = await client.query(
      `select id, hash, created_at, name from "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
      [],
      { mode: "object" },
    );
    dbMigrations = rows as MigrationRecord[];
  } catch (error) {
    // 42P01：记录表或它所在的模式不存在，数据库还没有执行过迁移。
    if (!(error instanceof PgError && error.code === "42P01")) throw error;
  } finally {
    await client.end();
  }
  const pending = getMigrationsToRun({ localMigrations, dbMigrations });
  if (pending.length > 0) {
    throw new Error(
      `数据库有 ${pending.length} 个迁移尚未执行：${pending.map((migration) => migration.name).join("、")}。先运行 migrate 命令执行迁移，见 README 的「数据库」。`,
    );
  }
}
