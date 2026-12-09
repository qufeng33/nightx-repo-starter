import { defineRelations } from "drizzle-orm";

import * as schema from "./schema/index.ts";

/** 表之间的关系，供关系查询（`db.query`）使用。关系只影响查询，外键约束写在表结构中。 */
export const relations = defineRelations(schema);
