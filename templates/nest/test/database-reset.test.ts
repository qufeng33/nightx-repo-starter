import { test as baseTest, describe, expect } from "vite-plus/test";

import {
  type ResetScope,
  checkResetScope,
  createTestDatabase,
  execute,
} from "./helpers/test-database.ts";

// 每个用例用一个新建的空库：用例建的表与外键留在库中，会改变同一个库上之后的结果。
const test = baseTest
  // 库的清理范围，默认为 APP_SCHEMAS 与 PRESERVED_TABLES，用例在所在的 describe 中覆盖。
  .extend("scope", {} as ResetScope)
  .extend("scratch", async ({ scope }, { onCleanup }) => {
    const scratch = await createTestDatabase("template1", scope);
    onCleanup(scratch.drop);
    return scratch;
  })
  // 在库上执行一条语句，返回结果的各行。
  .extend(
    "run",
    ({ scratch }) =>
      (statement: string) =>
        execute(scratch.database, statement),
  )
  .extend(
    "count",
    ({ run }) =>
      async (table: string) =>
        (await run(`select count(*)::int as n from ${table}`))[0]?.n,
  );

describe("reset()", () => {
  test("删除应用模式中各表的数据，迁移记录与序列不变", async ({ scratch, run, count }) => {
    await run("create table items (id int generated always as identity primary key, name text)");
    const inserted = await run("insert into items (name) values ('a'), ('b') returning id");
    await run("create schema drizzle");
    await run("create table drizzle.marker (value int)");
    await run("insert into drizzle.marker values (1)");

    await scratch.reset();

    expect(await count("items")).toBe(0);
    expect(await count("drizzle.marker")).toBe(1);
    // 用例按插入返回的行定位数据，不依赖 id 的具体值，清理不重置序列。
    const [row] = await run("insert into items (name) values ('c') returning id");
    expect(row?.id).toBe(Number(inserted.at(-1)?.id) + 1);
  });

  test("外键与普通触发器都不影响删除", async ({ scratch, run, count }) => {
    // 两张表互相引用：外键检查执行时，不论先删哪张都报错。
    await run("create table customers (id int primary key, last_order_id int)");
    await run("create table orders (id int primary key, customer_id int references customers)");
    await run("alter table customers add foreign key (last_order_id) references orders");
    await run("insert into customers values (1, null)");
    await run("insert into orders values (1, 1)");
    await run("update customers set last_order_id = 1");
    await run(
      "create function refuse() returns trigger language plpgsql as $$ begin raise exception '普通触发器执行了'; end $$",
    );
    await run(
      "create trigger refuse before delete on orders for each row execute function refuse()",
    );

    await scratch.reset();

    expect(await count("customers")).toBe(0);
    expect(await count("orders")).toBe(0);
  });

  test("分区表的各个分区都清理", async ({ scratch, run, count }) => {
    await run("create table events (at date not null) partition by range (at)");
    await run(
      "create table events_2026 partition of events for values from ('2026-01-01') to ('2027-01-01')",
    );
    await run("create table events_other partition of events default");
    await run("insert into events values ('2026-06-01'), ('2030-01-01')");

    await scratch.reset();

    expect(await count("events")).toBe(0);
  });

  describe("排除清单", () => {
    test.override("scope", { preserved: ["public.countries", "public.rates"] });

    test("排除清单中的表保留数据，分区表的各个分区一同保留", async ({ scratch, run, count }) => {
      await run("create table countries (code text primary key)");
      await run("insert into countries values ('CN')");
      await run("create table rates (day date not null) partition by range (day)");
      await run("create table rates_all partition of rates default");
      await run("insert into rates values ('2026-01-01')");
      await run("create table orders (country text references countries)");
      await run("insert into orders values ('CN')");

      await scratch.reset();

      expect(await count("countries")).toBe(1);
      expect(await count("rates")).toBe(1);
      expect(await count("orders")).toBe(0);
    });
  });

  describe("模式名含大写字母", () => {
    test.override("scope", { schemas: ["public", '"Billing"'] });

    test("检查与清理按同一种写法解析模式名", async ({ scratch, run, count, scope }) => {
      await run('create schema "Billing"');
      await run('create table "Billing".invoices (id int)');
      await run('insert into "Billing".invoices values (1)');

      await expect(checkResetScope(scratch.database, scope)).resolves.toBeUndefined();
      await scratch.reset();

      expect(await count('"Billing".invoices')).toBe(0);
    });
  });

  test("失败时一行也不删，错误带库名与原因", async ({ scratch, run, count }) => {
    await run("create table first (id int)");
    await run("create table second (id int)");
    await run("insert into first values (1)");
    await run("insert into second values (1)");
    // 两张表共用一个设为 ENABLE ALWAYS 的触发器，清理时照常执行，第二次删除时报错：不论先删哪张，报错前都已删掉
    // 一张表的数据。
    await run("create sequence deletes");
    await run(
      "create function refuse_second() returns trigger language plpgsql as $$ begin if nextval('deletes') > 1 then raise exception '拒绝删除'; end if; return null; end $$",
    );
    for (const table of ["first", "second"]) {
      await run(
        `create trigger refuse after delete on ${table} for each statement execute function refuse_second()`,
      );
      await run(`alter table ${table} enable always trigger refuse`);
    }

    await expect(scratch.reset()).rejects.toThrow(
      `清理测试库 ${scratch.database.DATABASE_NAME} 失败：拒绝删除`,
    );
    expect(await count("first")).toBe(1);
    expect(await count("second")).toBe(1);
  });
});

describe("checkResetScope()", () => {
  test.for([
    {
      case: "排除清单中的表引用要清理的表时报错",
      statements: [
        "create table parents (id int primary key)",
        "create table kept (parent_id int references parents)",
      ],
      scope: { preserved: ["public.kept"] },
      referencing: "kept",
      referenced: "parents",
    },
    {
      case: "应用模式以外的表引用要清理的表时报错",
      statements: [
        "create table parents (id int primary key)",
        "create schema audit",
        "create table audit.kept (parent_id int references parents)",
      ],
      scope: {},
      referencing: "audit.kept",
      referenced: "parents",
    },
    {
      case: "两端都是分区表，不清理的一端引用要清理的一端时报错",
      statements: [
        "create table parents (id int primary key) partition by range (id)",
        "create table parents_all partition of parents default",
        "create table kept (parent_id int references parents) partition by range (parent_id)",
        "create table kept_all partition of kept default",
      ],
      scope: { preserved: ["public.kept"] },
      referencing: "kept_all",
      referenced: "parents_all",
    },
  ])("$case", async ({ statements, scope, referencing, referenced }, { scratch, run }) => {
    for (const statement of statements) {
      await run(statement);
    }
    await expect(checkResetScope(scratch.database, scope)).rejects.toThrow(
      `表 ${referencing} 不清理，却有外键引用要清理的表 ${referenced}`,
    );
  });

  test("外键两端都要清理时不报错，包括分区表", async ({ scratch, run }) => {
    await run("create table parents (id int primary key) partition by range (id)");
    await run("create table parents_all partition of parents default");
    await run("create table children (parent_id int references parents)");
    await run(
      "create table events (parent_id int references parents) partition by range (parent_id)",
    );
    await run("create table events_all partition of events default");

    await expect(checkResetScope(scratch.database)).resolves.toBeUndefined();
  });

  test.for([
    {
      case: "范围中的模式不存在时报错",
      statements: [],
      scope: { schemas: ["public", "missing"] },
      message: "APP_SCHEMAS 中的模式 missing 不存在",
    },
    {
      case: "范围中的表不存在时报错",
      statements: [],
      scope: { preserved: ["public.missing"] },
      message: "PRESERVED_TABLES 中的 public.missing 不是已有的表",
    },
    {
      case: "范围中的表是视图时报错",
      statements: ["create view countries as select 'CN' as code"],
      scope: { preserved: ["public.countries"] },
      message: "PRESERVED_TABLES 中的 public.countries 不是已有的表",
    },
  ])("$case", async ({ statements, scope, message }, { scratch, run }) => {
    for (const statement of statements) {
      await run(statement);
    }
    await expect(checkResetScope(scratch.database, scope)).rejects.toThrow(message);
  });
});
