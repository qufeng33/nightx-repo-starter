import type { Pool, PostgresDatabase } from "drizzle-orm/postgres";

import type { relations } from "./relations.ts";

/**
 * 用 `@InjectDrizzle()` 注入的数据库的类型。`$client` 是 `@nestjs/drizzle` 创建的驱动连接池，只在
 * `src/database/` 中使用，见 README 的「数据库」。
 */
export type Database = PostgresDatabase<typeof relations> & { $client: Pool };
