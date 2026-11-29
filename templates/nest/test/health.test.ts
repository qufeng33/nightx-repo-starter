import { describe, expect } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

const test = createAppTest();

const PROBES = ["/livez", "/readyz"];

describe("健康检查", () => {
  test.for(PROBES)("%s 返回 200", async (url, { app }) => {
    const response = await app.inject({ method: "GET", url });
    expect(response.statusCode).toBe(200);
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
