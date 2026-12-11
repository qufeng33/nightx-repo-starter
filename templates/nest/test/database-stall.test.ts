import { expect, inject } from "vite-plus/test";

import { startTcpProxy } from "./helpers/tcp-proxy.ts";
import { test as baseTest } from "./helpers/test-app.ts";

// 应用经 TCP 代理连接数据库，代理能让连接中的数据有去无回，模拟网络黑洞：查询既不返回也不报错。
const test = baseTest
  .extend("proxy", { scope: "file" }, async ({}, { onCleanup }) => {
    const server = inject("databaseServer");
    const proxy = await startTcpProxy(server.DATABASE_HOST, Number(server.DATABASE_PORT));
    onCleanup(() => proxy.close());
    return proxy;
  })
  .override("environment", ({ proxy }) => ({
    DATABASE_HOST: "127.0.0.1",
    DATABASE_PORT: String(proxy.port),
  }));

test(
  "网络中断时 /readyz 返回 503 并关闭卡住的连接，恢复后返回 200",
  { timeout: 20_000 },
  async ({ app, db, proxy }) => {
    const pool = db.$client;
    // 先让连接池中有一条经代理的连接。
    const before = await app.inject({ method: "GET", url: "/readyz" });
    expect(before.statusCode, before.body).toBe(200);
    expect(pool.size).toBe(1);

    proxy.blackhole = true;
    const down = await app.inject({ method: "GET", url: "/readyz" });
    expect(down.statusCode, down.body).toBe(503);
    // 检查的时限到了，terminus 中止传给查询的 signal，驱动发出的取消请求同样没有回音，5 秒后驱动关闭这条连接，它离开
    // 连接池。查询不随检查取消时，连接一直卡在查询上，留在连接池中却不能再用。
    await expect.poll(() => pool.size, { timeout: 10_000, interval: 50 }).toBe(0);

    proxy.blackhole = false;
    const up = await app.inject({ method: "GET", url: "/readyz" });
    expect(up.statusCode, up.body).toBe(200);
  },
);
