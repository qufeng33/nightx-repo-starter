import { Logger } from "@nestjs/common";
import { type ConnectConfig, connect, drizzle } from "drizzle-orm/postgres";
import { migrate } from "drizzle-orm/postgres/migrator";

/** 迁移文件所在的目录，相对于当前工作目录，同 `drizzle.config.ts` 的 `out`。 */
const MIGRATIONS_FOLDER = "drizzle";

/**
 * 迁移时持有的会话级咨询锁的键，任取的常量。同一个数据库中，别的咨询锁不要用这个值。
 * 咨询锁按数据库区分，不同数据库的迁移互不等待。
 */
export const MIGRATION_LOCK_KEY = 4_237_510_981;

/**
 * 执行尚未执行的迁移。应用启动时与 `dist/migrate.mjs` 都调用它。
 *
 * 先在一条专用连接上取得咨询锁，同一数据库上同时开始的迁移因此依次执行，后执行的发现没有待执行的迁移。
 * Drizzle 的迁移器自己不加锁：它先读出已执行的迁移，再在一个事务中执行其余的，并发时同一个迁移会执行两次。
 * 锁被占用时一直等待，不设时限：时限短于正在执行的迁移时，排队的实例启动失败，被反复重启。等待的上限由部署决定：
 * 应用启动时是 `startupProbe`，单独运行 `dist/migrate.mjs` 时是发布任务自己的时限。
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
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS_FOLDER });
    logger.log("迁移已是最新");
  } finally {
    await client.end();
  }
}
