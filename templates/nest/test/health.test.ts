import { describe, expect } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

const test = createAppTest();

describe("健康检查", () => {
  test.for(["/livez", "/readyz"])("%s 返回 200", async (url, { app }) => {
    const response = await app.inject({ method: "GET", url });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok" });
  });

  test("成功的探针请求不记录请求日志", async ({ app, logs }) => {
    const probes = await Promise.all([
      app.inject({ method: "GET", url: "/livez" }),
      app.inject({ method: "GET", url: "/readyz" }),
    ]);
    // 对照：同一份日志里，其他请求照常记录。
    const other = await app.inject({ method: "GET", url: "/missing" });

    const loggedTraceIds = logs.lines.map((line) => line.traceId);
    expect(loggedTraceIds).toContain(other.headers["x-trace-id"]);
    for (const probe of probes) {
      expect(loggedTraceIds).not.toContain(probe.headers["x-trace-id"]);
    }
  });
});
