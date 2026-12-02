import { describe, expect, inject } from "vite-plus/test";

import { test } from "./helpers/test-app.ts";
import { execute } from "./helpers/test-database.ts";

const PROBES = ["/livez", "/readyz"];

describe("健康检查", () => {
  test.for(PROBES)("%s 返回 200", async (url, { app }) => {
    const response = await app.inject({ method: "GET", url });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok" });
  });

  test("探针没有追踪 id，也不记请求日志", async ({ app, logs }) => {
    const probes = await Promise.all(PROBES.map((url) => app.inject({ method: "GET", url })));
    // 对照：同一份日志里，/api 下的请求照常记录。
    const other = await app.inject({ method: "GET", url: "/api/missing" });

    expect(logs.lines.map((line) => line.traceId)).toContain(other.headers["x-trace-id"]);
    for (const probe of probes) {
      expect(probe.headers["x-trace-id"]).toBeUndefined();
    }
    for (const url of PROBES) {
      expect(logs.requestUrls).not.toContain(url);
    }
  });
});

describe("就绪探针的数据库检查", () => {
  /**
   * 结束连到 `database` 的全部连接，模拟数据库重启或故障切换，返回结束的连接数。每条连接都要在 5 秒内退出，
   * 否则之后的请求可能还落在它上面。
   */
  const terminateConnections = async (database: { DATABASE_NAME: string }) => {
    const rows = await execute(
      inject("databaseServer"),
      `select pg_terminate_backend(pid, 5000) as terminated from pg_stat_activity where datname = '${database.DATABASE_NAME}'`,
    );
    expect(rows.map((row) => row.terminated)).not.toContain(false);
    return rows.length;
  };

  test("连接被数据库终止后，/readyz 仍返回 200", async ({ app, database }) => {
    // 先让连接池中有连接。
    const before = await app.inject({ method: "GET", url: "/readyz" });
    expect(before.statusCode, before.body).toBe(200);
    expect(await terminateConnections(database)).toBeGreaterThan(0);
    const response = await app.inject({ method: "GET", url: "/readyz" });
    expect(response.statusCode, response.body).toBe(200);
  });

  test(
    "数据库拒绝连接时 /readyz 返回 503、/livez 仍返回 200，恢复后 /readyz 返回 200",
    { timeout: 10_000 },
    async ({ app, database, onTestFinished }) => {
      const allowConnections = async (allow: boolean) => {
        await execute(
          inject("databaseServer"),
          `alter database ${database.DATABASE_NAME} allow_connections ${allow}`,
        );
      };
      onTestFinished(() => allowConnections(true));
      await allowConnections(false);
      await terminateConnections(database);

      const down = await app.inject({ method: "GET", url: "/readyz" });
      expect(down.statusCode, down.body).toBe(503);
      expect(down.json()).toMatchObject({ error: { database: { status: "down" } } });
      // 存活探针不检查数据库，否则数据库故障时 Kubernetes 会反复重启 Pod。
      const live = await app.inject({ method: "GET", url: "/livez" });
      expect(live.statusCode, live.body).toBe(200);

      await allowConnections(true);
      // 建立连接失败后，连接池在后台重试，间隔最长 2 秒；重新连上之前的检查仍返回 503。
      await expect
        .poll(
          async () => {
            const up = await app.inject({ method: "GET", url: "/readyz" });
            return { statusCode: up.statusCode, body: up.body };
          },
          { timeout: 5_000 },
        )
        .toMatchObject({ statusCode: 200 });
    },
  );
});
