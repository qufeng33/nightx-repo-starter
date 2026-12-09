import type { Database } from "#/database/database.ts";
import { type User, userColumns, users } from "#/database/schema/users.ts";
import { testPasswordHasher } from "#test/helpers/password-hasher.ts";

/** {@link createUser} 创建的用户默认的密码，符合设置密码的规则。 */
export const TEST_PASSWORD = "Test-Password-1";

const testPasswordHash = await testPasswordHasher.hash(TEST_PASSWORD);

let sequence = 0;

/** 在 `db` 中创建一个用户。默认用户名不重复、密码为 {@link TEST_PASSWORD}、不须修改密码，`overrides` 覆盖各列。 */
export async function createUser(
  db: Database,
  overrides: Partial<typeof users.$inferInsert> = {},
): Promise<User> {
  sequence += 1;
  const [user] = await db
    .insert(users)
    .values({ username: `user-${sequence}`, passwordHash: testPasswordHash, ...overrides })
    .returning(userColumns);
  if (user === undefined) throw new Error("插入用户后没有返回行");
  return user;
}
